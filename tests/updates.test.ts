import {expect,it} from 'vitest';
import {parseRelease} from '../src/platform/updates';

const release={code:20,version:'1.7',size:4700000,sha256:'a'.repeat(64),notes:'更新'};
it('accepts the Pages manifest',()=>expect(parseRelease(release)).toEqual(release));
it.each([{code:-1},{code:1.5},{size:0},{size:200000000},{sha256:'bad'},{version:'unknown'},{notes:42}])('rejects invalid release data %o',data=>{
  expect(()=>parseRelease({...release,...data} as typeof release)).toThrow();
});
