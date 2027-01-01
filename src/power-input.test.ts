import { describe, expect, it } from 'vitest';
import { isNonPointerClick, isPowerTap, trackPowerPress, type PowerPress } from './power-input';

const rect = { left: 10, right: 170, top: 100, bottom: 148 };
const press = (x=90,y=124):PowerPress => ({ id: 1, x, y, moved: false });
const pointer = (x:number,y:number,id=1) => ({ pointerId:id, clientX:x, clientY:y });

describe('power button gestures', () => {
  it('accepts a stationary press and small finger drift', () => {
    expect(isPowerTap(press(),pointer(90,124),rect)).toBe(true);
    expect(isPowerTap(press(),pointer(98,129),rect)).toBe(true);
  });
  it('accepts small drift beyond any edge of the button', () => {
    for(const [x,y,dx,dy] of [[11,124,-8,0],[169,124,8,0],[90,101,0,-8],[90,147,0,8]]){
      expect(isPowerTap(press(x,y),pointer(x+dx,y+dy),rect)).toBe(true);
    }
  });
  it('does not accept a larger movement even inside the button', () => {
    const d=press();
    expect(isPowerTap(d,pointer(105,124),rect)).toBe(false);
    expect(d.moved).toBe(true);
  });
  it('remembers a drag even when the pointer returns to its starting point', () => {
    const d=press();
    expect(trackPowerPress(d,pointer(90,180))).toBe(true);
    expect(isPowerTap(d,pointer(90,124),rect)).toBe(false);
  });
  it('ignores a different finger without modifying the original gesture', () => {
    const d=press();
    expect(trackPowerPress(d,pointer(90,180,2))).toBe(false);
    expect(isPowerTap(d,pointer(90,124,2),rect)).toBe(false);
    expect(d.moved).toBe(false);
  });
  it('rejects a release outside the button and tolerance', () => {
    expect(isPowerTap(press(),pointer(90,170),rect)).toBe(false);
  });
  it('only allows non-pointer click fallback', () => {
    expect(isNonPointerClick({detail:0} as MouseEvent)).toBe(true);
    expect(isNonPointerClick({detail:1} as MouseEvent)).toBe(false);
    expect(isNonPointerClick({detail:0,pointerType:'touch'} as PointerEvent)).toBe(false);
  });
});
