import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { registerConnectionIpcHandler } from './connection-ipc.js';
import { createConfigIpcHandlers } from './config-ipc.js';
import { readConfig, writeConfig } from './config.js';

type HealthCallbacks = { markStarted?: () => void; release?: () => void };

void test('connection health completes before connection:save preserves concurrent device config updates', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'henshin-connection-ipc-'));
  const previousFetch = globalThis.fetch;
  try {
    const initial = {
      connection: { url: 'http://old.local/api', token: 'saved-old-token' },
      mappings: { comics: '/comics' },
      readers: [
        { id: 'reader', name: 'Reader', mode: 'system' as const, args: [], isDefault: true },
      ],
    };
    await writeConfig(directory, initial);
    let config = await readConfig(directory);
    const configHandlers = createConfigIpcHandlers(
      () => config,
      (next) => {
        config = next;
      },
      (next) => writeConfig(directory, next),
    );
    let testConnection:
      | ((
          _event: unknown,
          candidate: { url: string; token: string },
        ) => Promise<{ serverId: string; version: string }>)
      | undefined;
    registerConnectionIpcHandler(
      {
        handle: (channel, listener) => {
          assert.equal(channel, 'connection:test');
          testConnection = listener;
        },
      },
      () => config,
    );
    assert.ok(testConnection);
    let responseStatus = 401;
    let responseOverride: Response | undefined;
    let holdSuccessfulHealth = false;
    const healthCallbacks: HealthCallbacks = {};
    const healthStarted = new Promise<void>((resolve) => {
      healthCallbacks.markStarted = resolve;
    });
    const healthGate = new Promise<void>((resolve) => {
      healthCallbacks.release = resolve;
    });
    let authorization = '';
    globalThis.fetch = async (_input, init) => {
      authorization = new Headers(init?.headers).get('Authorization') ?? '';
      if (holdSuccessfulHealth) {
        healthCallbacks.markStarted?.();
        await healthGate;
      }
      if (responseOverride) {
        return responseOverride;
      }
      return responseStatus === 200
        ? Response.json({ serverId: 'candidate', version: '1.2.3' })
        : Response.json(
            { error: 'Candidate rejected the bearer token.' },
            { status: responseStatus },
          );
    };

    await assert.rejects(
      testConnection({}, { url: 'http://new.local', token: 'wrong-token' }),
      /Candidate rejected the bearer token\./,
    );
    assert.deepEqual(config, initial);
    assert.deepEqual(
      JSON.parse(await readFile(path.join(directory, 'desktop-config.json'), 'utf8')),
      initial,
    );

    for (const malformedResponse of [new Response(null, { status: 204 }), Response.json({})]) {
      responseOverride = malformedResponse;
      await assert.rejects(
        testConnection({}, { url: 'http://new.local', token: 'candidate-token' }),
        /invalid health response/,
      );
      assert.deepEqual(config, initial);
      assert.deepEqual(
        JSON.parse(await readFile(path.join(directory, 'desktop-config.json'), 'utf8')),
        initial,
      );
    }
    responseOverride = undefined;

    responseStatus = 200;
    await assert.rejects(
      testConnection({}, { url: 'http://new.local', token: '' }),
      /Set the server URL and bearer token/,
    );
    assert.deepEqual(
      await testConnection({}, { url: 'http://new.local', token: 'candidate-token' }),
      {
        serverId: 'candidate',
        version: '1.2.3',
      },
    );
    assert.equal(authorization, 'Bearer candidate-token');
    assert.deepEqual(await testConnection({}, { url: 'http://old.local/other-path', token: '' }), {
      serverId: 'candidate',
      version: '1.2.3',
    });
    assert.equal(authorization, 'Bearer saved-old-token');

    holdSuccessfulHealth = true;
    const checking = testConnection({}, { url: 'http://old.local/other-path', token: '' });
    await healthStarted;
    const updatedReaders = [{ ...initial.readers[0], name: 'Changed during health check' }];
    await configHandlers['reader:save']({}, updatedReaders);
    healthCallbacks.release?.();
    assert.deepEqual(await checking, { serverId: 'candidate', version: '1.2.3' });

    await configHandlers['connection:save']({}, { url: 'http://old.local/other-path', token: '' });
    config = await readConfig(directory);
    assert.deepEqual(config.connection, {
      url: 'http://old.local/other-path',
      token: 'saved-old-token',
    });
    assert.deepEqual(config.mappings, initial.mappings);
    assert.deepEqual(config.readers, updatedReaders);
  } finally {
    globalThis.fetch = previousFetch;
    await rm(directory, { recursive: true, force: true });
  }
});
