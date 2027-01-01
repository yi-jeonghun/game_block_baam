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
  suspend=vi.fn(async()=>{this.state='suspended';});
  constructor(){created++;FakeAudioContext.last=this;}
}
beforeEach(()=>{
  vi.useFakeTimers();
  created=0;
  const values=new Map<string,string>();
  vi.stubGlobal('localStorage',{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v)});
  vi.stubGlobal('window',{AudioContext:FakeAudioContext});
  vi.stubGlobal('document',{hidden:false});
  vi.stubGlobal('navigator',{userAgent:'Chromium desktop',maxTouchPoints:0});
});
afterEach(()=>{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();});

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
  it('queues a touchstart effect and flushes it only once after a gesture unlocks audio',async()=>{
    const s=new SoundEffects();
    s.play('place');
    expect(created).toBe(0);
    s.unlock();
    await Promise.resolve();
    const ctx=FakeAudioContext.last;
    expect(ctx.createOscillator).toHaveBeenCalledTimes(2);
    s.unlock();
    expect(ctx.createOscillator).toHaveBeenCalledTimes(2);
    expect(s.isReady).toBe(true);
  });
  it('retries an interrupted context on a later gesture',async()=>{
    const s=new SoundEffects();s.unlock();await Promise.resolve();
    const ctx=FakeAudioContext.last;
    ctx.state='interrupted';
    s.play('select');
    expect(ctx.createOscillator).not.toHaveBeenCalled();
    s.unlock();await Promise.resolve();
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(ctx.createOscillator).toHaveBeenCalledOnce();
  });
  it('does not replay stale or muted queued sounds',async()=>{
    vi.useFakeTimers();
    try {
      const s=new SoundEffects();
      s.play('bomb');vi.advanceTimersByTime(800);s.unlock();await Promise.resolve();
      const ctx=FakeAudioContext.last;
      expect(ctx.createOscillator).not.toHaveBeenCalled();
      ctx.state='interrupted';s.play('select');s.setEnabled(false);s.setEnabled(true);
      await Promise.resolve();
      expect(ctx.createOscillator).not.toHaveBeenCalled();
    } finally {vi.useRealTimers();}
  });
  it('uses an iPhone media session only while enabled and releases it when paused',async()=>{
    const session={type:'auto'};
    vi.stubGlobal('navigator',{userAgent:'iPhone',maxTouchPoints:5,audioSession:session});
    const s=new SoundEffects();s.unlock();await Promise.resolve();
    expect(session.type).toBe('playback');
    s.pause();expect(session.type).toBe('auto');
    s.unlock();await Promise.resolve();
    expect(session.type).toBe('playback');
    s.setEnabled(false);expect(session.type).toBe('auto');
  });
  it('suspends audio after five silent seconds, then resumes on the next gesture',async()=>{
    const session={type:'auto'};
    vi.stubGlobal('navigator',{userAgent:'iPhone',maxTouchPoints:5,audioSession:session});
    const s=new SoundEffects();s.unlock();await Promise.resolve();
    const ctx=FakeAudioContext.last;
    vi.advanceTimersByTime(4500);s.play('place');
    vi.advanceTimersByTime(4999);expect(ctx.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(ctx.state).toBe('suspended');expect(session.type).toBe('auto');
    expect(s.isAvailable).toBe(true);expect(s.isReady).toBe(false);
    s.play('select');s.unlock();await Promise.resolve();
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(ctx.createOscillator).toHaveBeenCalledTimes(3);
    expect(s.isReady).toBe(true);expect(session.type).toBe('playback');
    s.setEnabled(false);expect(ctx.state).toBe('suspended');
    expect(s.isAvailable).toBe(false);
  });
  it('falls back silently when Web Audio is unavailable',()=>{
    vi.stubGlobal('window',{});
    const s=new SoundEffects();
    expect(()=>{s.unlock();s.play('bomb');}).not.toThrow();
    expect(created).toBe(0);
  });
});
