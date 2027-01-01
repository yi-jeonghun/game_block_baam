import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundEffects, type SoundEffect } from './sound';

function param(value=0){return {value,setValueAtTime:vi.fn(),exponentialRampToValueAtTime:vi.fn()};}
function node(){return {connect:vi.fn(),disconnect:vi.fn(),start:vi.fn(),stop:vi.fn(),onended:null};}
let created=0;
class FakeAudioContext {
  state='suspended';
  currentTime=1;
  sampleRate=48000;
  destination={};
  static last:FakeAudioContext;
  createGain=vi.fn(()=>({...node(),gain:param()}));
  createDynamicsCompressor=vi.fn(node);
  createBuffer=vi.fn(()=>({getChannelData:()=>new Float32Array(10)}));
  createOscillator=vi.fn(()=>({...node(),frequency:param(),type:'sine'}));
  createBufferSource=vi.fn(()=>({...node(),buffer:null}));
  createBiquadFilter=vi.fn(()=>({...node(),frequency:param(),Q:param(),type:'lowpass'}));
  resume=vi.fn(async()=>{this.state='running';});
  constructor(){created++;FakeAudioContext.last=this;}
}
beforeEach(()=>{
  created=0;
  const values=new Map<string,string>();
  vi.stubGlobal('localStorage',{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)});
  vi.stubGlobal('window',{AudioContext:FakeAudioContext});
  vi.stubGlobal('document',{hidden:false});
});
afterEach(()=>vi.unstubAllGlobals());

describe('sound effects',()=>{
  it('does not create an AudioContext until a user gesture unlocks it',()=>{
    const s=new SoundEffects();
    s.play('place');
    expect(created).toBe(0);
    s.unlock();
    expect(created).toBe(1);
    expect(FakeAudioContext.last.resume).toHaveBeenCalledOnce();
  });
  it('synthesizes every effect using audio nodes after unlock',()=>{
    const s=new SoundEffects();s.unlock();
    const effects: SoundEffect[]=['select','place','invalid','line','spawn','bomb','gravity','lightning','gameOver'];
    for(const effect of effects)s.play(effect);
    const ctx=FakeAudioContext.last;
    expect(ctx.createOscillator.mock.calls.length).toBeGreaterThanOrEqual(effects.length);
    expect(ctx.createBufferSource.mock.calls.length).toBeGreaterThan(0);
    for(const voice of ctx.createOscillator.mock.results){
      expect(voice.value.start).toHaveBeenCalledOnce();
      expect(voice.value.stop).toHaveBeenCalledOnce();
    }
  });
  it('mutes active output immediately and persists the setting across reloads',()=>{
    const s=new SoundEffects();s.unlock();
    const ctx=FakeAudioContext.last;
    const master=ctx.createGain.mock.results[0].value;
    s.setEnabled(false);
    expect(master.gain.setValueAtTime).toHaveBeenCalledWith(0,ctx.currentTime);
    s.play('bomb');
    expect(ctx.createOscillator).not.toHaveBeenCalled();
    const reloaded=new SoundEffects();
    expect(reloaded.isEnabled).toBe(false);
    reloaded.unlock();
    expect(created).toBe(1);
    s.setEnabled(true);
    expect(s.isEnabled).toBe(true);
    s.play('place');
    expect(ctx.createOscillator).toHaveBeenCalled();
  });
  it('falls back silently when Web Audio is unavailable',()=>{
    vi.stubGlobal('window',{});
    const s=new SoundEffects();
    expect(()=>{s.unlock();s.play('bomb');}).not.toThrow();
    expect(created).toBe(0);
  });
});
