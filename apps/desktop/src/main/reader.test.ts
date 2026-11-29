import test from 'node:test';
import assert from 'node:assert/strict';
import { launchReader } from './reader.js';
import type { ReaderChild, ReaderSpawner } from './reader.js';

void test('system mode delegates to OS association and reports failure', async()=>{
  let got=''; await launchReader({id:'s',name:'',mode:'system',args:[],isDefault:true},'/books/a.zip',async file=>{got=file;return '';}); assert.equal(got,'/books/a.zip');
  await assert.rejects(launchReader({id:'s',name:'',mode:'system',args:[],isDefault:true},'/x',async()=> 'no app'),/no app/);
});
void test('executable mode uses argument boundaries and shell false',async()=>{
  const child: ReaderChild = {
    unref() {},
    once(event, callback) {
      if (event === 'spawn') {
        setImmediate(() => callback());
      }
      return this;
    },
  };
  const mock: ReaderSpawner = (command, args, options) => {
    assert.deepEqual([command, args, options], [
      '/reader',
      ['-a', '/Applications/Reader.app', '--label=value with spaces', '/books/[name] $(x);.zip'],
      { detached: true, stdio: 'ignore', shell: false },
    ]);
    return child;
  };
  await launchReader(
    { id: 'a', name: '', mode: 'executable', executable: '/reader', args: ['-a', '/Applications/Reader.app', '--label=value with spaces'], isDefault: true },
    '/books/[name] $(x);.zip',
    async () => '',
    mock,
  );
});
