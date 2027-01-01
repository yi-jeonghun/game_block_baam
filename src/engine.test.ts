import { describe, it, expect } from 'vitest';
import { Engine, type Piece } from './engine';
const single:Piece={cells:[{x:0,y:0}],color:2};
const testEngine=(random=()=>.9, clock=()=>1000)=>{const e=new Engine(random,clock);e.board=e.board.map(r=>r.map(()=>null));e.hand=[single,single,single];return e;};
function almostRow(e:Engine,y:number){for(let x=0;x<7;x++)e.board[y][x]={color:0};}
describe('Block Baam engine',()=>{
  it('rejects overlap/out of bounds without consuming a piece',()=>{const e=testEngine();e.board[0][0]={color:1};expect(e.place(0,0,0)).toBeNull();expect(e.place(0,-1,0)).toBeNull();expect(e.hand[0]).toBe(single);expect(e.score).toBe(0);});
  it('clears intersecting rows and columns only once',()=>{const e=testEngine();almostRow(e,7);for(let y=0;y<7;y++)e.board[y][7]={color:1};const r=e.place(0,7,7)!;expect(r.effects[0].cells).toHaveLength(15);expect(e.board.flat().filter(Boolean)).toHaveLength(0);expect(e.score).toBe(360);});
  it('refills only when all three pieces have been used',()=>{const e=testEngine();e.place(0,0,0);expect(e.hand[0]).toBeNull();e.place(1,1,0);e.place(2,2,0);expect(e.hand.every(Boolean)).toBe(true);});
  it('spawns a timed box and expires it without deleting the block',()=>{let now=1000;const e=testEngine(()=>0,()=>now);expect(e.place(0,0,0)?.spawned).toBe(true);expect(e.board[0][0]?.chest?.expiresAt).toBe(11000);now=11000;expect(e.expire()).toBe(true);expect(e.board[0][0]).toEqual({color:2});});
  it('does not trigger expired boxes',()=>{const e=testEngine();almostRow(e,4);e.board[4][3]!.chest={id:1,expiresAt:1000};const r=e.place(0,7,4)!;expect(r.chests).toBe(0);expect(r.effects.map(x=>x.type)).toEqual(['line']);});
  it('triggers bomb and boxes caught in its blast',()=>{const e=testEngine(()=>.2);almostRow(e,4);e.board[4][3]!.chest={id:1,expiresAt:2000};e.board[3][3]={color:0,chest:{id:2,expiresAt:2000}};e.board[2][3]={color:1};const r=e.place(0,7,4)!;expect(r.chests).toBe(2);expect(r.effects.map(e=>e.type)).toEqual(['line','bomb','bomb']);expect(e.board[2][3]).toBeNull();});
  it('gravity preserves active boxes, compacts columns and clears new lines',()=>{const e=testEngine(()=>.6);almostRow(e,4);e.board[4][2]!.chest={id:1,expiresAt:2000};for(let x=0;x<8;x++)e.board[x%3][x]={color:2};e.board[0][0]!.chest={id:2,expiresAt:3000};const r=e.place(0,7,4)!;expect(r.chests).toBe(2);expect(r.effects.map(e=>e.type)).toContain('gravity');expect(e.board.flat().filter(Boolean)).toHaveLength(0);});
  it('lightning triggers and removes another line',()=>{const e=testEngine(()=>.9);almostRow(e,4);e.board[4][2]!.chest={id:1,expiresAt:2000};e.board[0][2]={color:0};expect(e.place(0,7,4)?.effects.map(e=>e.type)).toEqual(['line','lightning']);expect(e.board[0][2]).toBeNull();});
  it('detects game over when none of the remaining pieces fit',()=>{const e=testEngine();const long={cells:[{x:0,y:0},{x:1,y:0}],color:0};e.board=e.board.map((row,y)=>row.map((_,x)=>(x+y)%2===0?{color:1}:null));e.hand=[single,long,long];e.place(0,1,0);expect(e.over).toBe(true);});
});
