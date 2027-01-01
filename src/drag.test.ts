import { describe, expect, it } from 'vitest';
import { snapAnchor, touchDragAnchor, TOUCH_DRAG } from './drag';
import type { Piece } from './engine';

const grid = {x:18,y:12,cell:48,size:8};
const single:Piece={cells:[{x:0,y:0}],color:0};
const square:Piece={cells:[{x:0,y:0},{x:1,y:0},{x:0,y:1},{x:1,y:1}],color:0};
const start={x:210,y:470};
describe('mobile drag projection',()=>{
  it('moves farther vertically than the original 1:1 movement with the same lift',()=>{
    const current={x:210,y:370};
    const old=snapAnchor(single,{x:current.x,y:current.y-TOUCH_DRAG.lift},grid);
    const next=touchDragAnchor(single,start,current,grid)!;
    expect(next.y).toBeLessThan(old.y);
    expect(old.y-next.y).toBeGreaterThanOrEqual(1);
  });
  it('reaches the top row with a substantially shorter finger movement',()=>{
    expect(touchDragAnchor(single,start,{x:210,y:250},grid)?.y).toBe(0);
  });
  it('reaches the bottom row with a short upward movement',()=>{
    expect(touchDragAnchor(single,start,{x:210,y:440},grid)?.y).toBe(7);
  });
  it('does not place blocks during a horizontal swipe along the tray',()=>{
    expect(touchDragAnchor(single,start,{x:300,y:470},grid)).toBeNull();
  });
  it('does not place a lifted block while its virtual center remains below the board',()=>{
    expect(touchDragAnchor(single,start,{x:210,y:460},grid)).toBeNull();
  });
  it('clamps large pieces to the top and side edges',()=>{
    expect(touchDragAnchor(square,start,{x:420,y:100},grid)).toEqual({x:6,y:0});
    expect(touchDragAnchor(square,start,{x:0,y:100},grid)).toEqual({x:0,y:0});
  });
  it('keeps mouse and tap snapping at the original grid coordinates',()=>{
    expect(snapAnchor(single,{x:42,y:36},grid)).toEqual({x:0,y:0});
    expect(snapAnchor(square,{x:354,y:348},grid)).toEqual({x:6,y:6});
  });
});
