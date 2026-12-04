import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';

const root = path.resolve(import.meta.dirname, '..');
const manifest = await readFile(path.join(root, 'server/Cargo.toml'), 'utf8');
const version = manifest.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
if (!version) {
  throw new Error('Could not read server version from Cargo.toml');
}

const platform =
  process.platform === 'darwin'
    ? 'darwin'
    : process.platform === 'win32'
      ? 'windows'
      : process.platform;
const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'x64' : process.arch;
if (!['darwin', 'linux', 'windows'].includes(platform) || !['arm64', 'x64'].includes(arch)) {
  throw new Error(`Unsupported native packaging target: ${platform}-${arch}`);
}
if (platform === 'windows' && arch !== 'x64') {
  throw new Error(`Unsupported Windows packaging target: ${arch}`);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${command} exited with status ${result.status}`);
  }
}

run('cargo', ['build', '--release', '--locked'], { cwd: path.join(root, 'server') });

const binaryName = platform === 'windows' ? 'henshin-server.exe' : 'henshin-server';
const binary = path.join(root, 'server/target/release', binaryName);
const readme = path.join(root, 'README.md');
const releaseDir = path.join(root, 'dist/release');
await mkdir(releaseDir, { recursive: true });
const base = `henshin-server-${version}-${platform}-${arch}`;
const archive = path.join(releaseDir, `${base}.${platform === 'windows' ? 'zip' : 'tar.gz'}`);
const staging = await mkdtemp(path.join(tmpdir(), 'henshin-server-package-'));
try {
  await copyFile(binary, path.join(staging, binaryName));
  await copyFile(readme, path.join(staging, 'README.md'));
  if (platform === 'windows') {
    run('tar.exe', ['-a', '-c', '-f', archive, '-C', staging, binaryName, 'README.md']);
  } else {
    run('tar', ['-czf', archive, '-C', staging, binaryName, 'README.md']);
  }

  const checksum = createHash('sha256')
    .update(await readFile(archive))
    .digest('hex');
  await writeFile(`${archive}.sha256`, `${checksum}  ${path.basename(archive)}\n`);

  const extracted = await mkdtemp(path.join(tmpdir(), 'henshin-server-smoke-'));
  try {
    if (platform === 'windows') {
      run('tar.exe', ['-xf', archive, '-C', extracted]);
    } else {
      run('tar', ['-xzf', archive, '-C', extracted]);
    }
    const extractedBinary = path.join(extracted, binaryName);
    await smoke(extractedBinary, extracted);
    if (platform === 'darwin') {
      checkMacLinkage(extractedBinary);
    }
    process.stdout.write(
      `Server artifact: ${archive}\nChecksum: ${archive}.sha256\nNative runtime smoke: passed (${platform}-${arch})\n`,
    );
  } finally {
    await rm(extracted, { recursive: true, force: true });
  }
} finally {
  await rm(staging, { recursive: true, force: true });
}

async function smoke(executable, cwd) {
  run(executable, ['--help'], { cwd });
  const dataDir = path.join(cwd, 'synthetic-data');
  const { spawn } = await import('node:child_process');
  const proc = spawn(
    executable,
    ['serve', '--data-dir', dataDir, '--listen', '127.0.0.1:0', '--token', 'synthetic-ci-token'],
    {
      cwd,
      env: { ...process.env, RUST_LOG: 'info' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const closed = new Promise((resolve) => {
    proc.once('close', resolve);
  });
  let stdout = '';
  let stderr = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const syntheticCookieValue = 'synthetic-smoke-cookie-marker';
  const syntheticCookie = `session=${syntheticCookieValue}`;
  const diagnostics = () =>
    `stdout:\n${stdout.replaceAll(syntheticCookieValue, '[redacted]')}\nstderr:\n${stderr.replaceAll(syntheticCookieValue, '[redacted]')}`;
  try {
    const deadline = Date.now() + 15_000;
    let address;
    let response;
    while (Date.now() < deadline) {
      if (proc.exitCode !== null) {
        throw new Error(`Extracted server exited early. ${diagnostics()}`);
      }
      address ??= stripVTControlCharacters(stdout).match(
        /(?:^|\r?\n)[^\r\n]*server listening address=(127\.0\.0\.1:\d+)\r?\n/,
      )?.[1];
      if (!address) {
        await new Promise((resolve) => {
          setTimeout(resolve, 50);
        });
        continue;
      }
      try {
        response = await fetch(`http://${address}/api/health`, {
          headers: { authorization: 'Bearer synthetic-ci-token' },
          signal: AbortSignal.timeout(1000),
        });
        if (response.ok) {
          break;
        }
      } catch {
        // Retry until the smoke test deadline.
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 150);
      });
    }
    if (!response?.ok) {
      const detail = address
        ? `health check at ${address} did not succeed`
        : 'no loopback listening address was reported';
      throw new Error(`Extracted server failed its health smoke (${detail}). ${diagnostics()}`);
    }
    const health = await response.json();
    if (
      typeof health.serverId !== 'string' ||
      !health.serverId ||
      typeof health.version !== 'string'
    ) {
      throw new Error(`Unexpected health response: ${JSON.stringify(health)}`);
    }

    const settingsUrl = `http://${address}/api/settings/eh`;
    const authorization = { authorization: 'Bearer synthetic-ci-token' };
    const savedResponse = await fetch(settingsUrl, {
      method: 'PUT',
      headers: { ...authorization, 'content-type': 'application/json' },
      body: JSON.stringify({ site: 'exhentai.org', cookieHeader: syntheticCookie }),
      signal: AbortSignal.timeout(1000),
    });
    const savedBody = await savedResponse.text();
    if (!savedResponse.ok || savedBody.includes(syntheticCookieValue)) {
      throw new Error('Settings save smoke failed or echoed the synthetic cookie');
    }
    const savedSettings = JSON.parse(savedBody);
    if (savedSettings.credentialsConfigured !== true) {
      throw new Error('Settings save smoke did not configure credentials');
    }

    const fetchedResponse = await fetch(settingsUrl, {
      headers: authorization,
      signal: AbortSignal.timeout(1000),
    });
    const fetchedBody = await fetchedResponse.text();
    if (!fetchedResponse.ok || fetchedBody.includes(syntheticCookieValue)) {
      throw new Error('Settings fetch smoke failed or echoed the synthetic cookie');
    }
    const fetchedSettings = JSON.parse(fetchedBody);
    if (fetchedSettings.credentialsConfigured !== true) {
      throw new Error('Settings fetch smoke did not retain configured credentials');
    }
  } finally {
    proc.kill('SIGTERM');
    const forceKill = setTimeout(() => proc.kill('SIGKILL'), 3000);
    forceKill.unref();
    await closed;
    clearTimeout(forceKill);
    if (stdout.includes(syntheticCookieValue) || stderr.includes(syntheticCookieValue)) {
      throw new Error('Extracted server output echoed the synthetic cookie');
    }
  }
}

function checkMacLinkage(executable) {
  const result = spawnSync('otool', ['-L', executable], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`otool failed: ${result.stderr}`);
  }
  const unexpected = result.stdout
    .split('\n')
    .filter(
      (line) =>
        /\(compatibility version/.test(line) &&
        !/^\s*\/usr\/lib\//.test(line) &&
        !/^\s*\/System\/Library\//.test(line),
    );
  if (unexpected.length) {
    throw new Error(`Unexpected non-system macOS linkage:\n${unexpected.join('\n')}`);
  }
  process.stdout.write('macOS dynamic linkage: system libraries only\n');
}
