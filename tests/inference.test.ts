import {describe,expect,it,vi} from 'vitest';
import {released,sustainable} from '../src/inference';

describe('production pose selection',()=>{
 it('keeps the qualified default while the cycling candidate misses real-time gates',()=>{
   expect(released).toBe('mediapipe');
 });
 it('requires twelve timed predictions, 15 fps and sub-100 ms p95',()=>{
  expect(sustainable(Array(11).fill(20))).toBe(false);
  expect(sustainable(Array(12).fill(66))).toBe(true);
  expect(sustainable(Array(12).fill(67))).toBe(false);
  expect(sustainable([...Array(11).fill(10),100])).toBe(false);
 });
 it('falls back during initialization but never substitutes engines in a benchmark',async()=>{
  const postMessage=vi.fn();
  const inference=vi.fn().mockResolvedValue([]);
  const detector=vi.fn(async (engine:string)=>{
    if(engine==='cycling')throw Error('Bad ONNX');
    return {engine,infer:inference};
  });
  vi.stubGlobal("self",{postMessage});
  vi.doMock('../src/inference',()=>({detector,released:'cycling',sustainable}));
  try {
   await import('../src/pose.worker');
   const send=(data:unknown)=>self.onmessage!(new MessageEvent('message',{data}));
   await send({init:true,benchmark:true,engine:'cycling'});
   expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({error:'Error: Bad ONNX'}));
   expect(detector).toHaveBeenCalledTimes(1);
   await send({init:true});
   expect(postMessage).toHaveBeenLastCalledWith({ready:true,engine:'mediapipe'});
   await send({image:{close:vi.fn()},t:101});
   await send({image:{close:vi.fn()},t:202});
   expect(inference).toHaveBeenCalledTimes(2);
   expect(detector).toHaveBeenCalledTimes(3);
  }finally{
   vi.doUnmock('../src/inference');
   vi.unstubAllGlobals();
   vi.resetModules();
  }
 });
});
