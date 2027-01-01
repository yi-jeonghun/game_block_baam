import { describe, it, expect } from 'vitest';
import { Engine, KEEP_SLOT, rotated, type Piece } from './engine';
const single:Piece={cells:[{x:0,y:0}],color:2};
const testEngine=(random=()=>.9, clock=()=>1000)=>{const e=new Engine(random,clock);e.board=e.board.map(r=>r.map(()=>null));e.hand=[single,single,single];return e;};
function almostRow(e:Engine,y:number){for(let x=0;x<7;x++)e.board[y][x]={color:0};}
describe('Block Baam engine',()=>{
  it('rejects overlap/out of bounds without consuming a piece',()=>{const e=testEngine();e.board[0][0]={color:1};expect(e.place(0,0,0)).toBeNull();expect(e.place(0,-1,0)).toBeNull();expect(e.hand[0]).toBe(single);expect(e.score).toBe(0);});
  it('clears intersecting rows and columns only once',()=>{const e=testEngine();almostRow(e,7);for(let y=0;y<7;y++)e.board[y][7]={color:1};const r=e.place(0,7,7)!;expect(r.effects[0].cells).toHaveLength(15);expect(e.board.flat().filter(Boolean)).toHaveLength(0);expect(e.score).toBe(360);});
  it('previews a complete row including the proposed block without changing any game state',()=>{
    let calls=0;const e=testEngine(()=>{calls++;return .99});almostRow(e,4);
    e.board[4][2]!.chest={id:1,expiresAt:2000,durationMs:20000,type:'bomb'};
    const before=JSON.stringify({board:e.board,hand:e.hand,score:e.score,best:e.best,keep:e.keepCredits,rotate:e.rotateCredits});
    const used=calls,preview=e.previewLines(single,7,4);
    expect(preview.count).toBe(1);expect(preview.cells).toEqual(Array.from({length:8},(_,x)=>({x,y:4})));
    expect(e.previewLines(single,7,4)).toEqual(preview);
    expect(JSON.stringify({board:e.board,hand:e.hand,score:e.score,best:e.best,keep:e.keepCredits,rotate:e.rotateCredits})).toBe(before);
    expect(calls).toBe(used);
    expect(e.place(0,7,4)?.effects[0].cells).toEqual(preview.cells);
  });
  it('previews intersecting row and column without counting their crossing twice',()=>{
    const e=testEngine();almostRow(e,7);for(let y=0;y<7;y++)e.board[y][7]={color:1};
    const preview=e.previewLines(single,7,7);
    expect(preview.count).toBe(2);expect(preview.cells).toHaveLength(15);
    expect(new Set(preview.cells.map(c=>c.x+','+c.y)).size).toBe(15);
    expect(e.place(0,7,7)?.effects[0].cells).toEqual(preview.cells);
  });
  it('shows nothing for invalid, overlapping, or valid non-clearing placements',()=>{
    const e=testEngine();almostRow(e,4);
    for(const [x,y] of [[-1,0],[8,4],[3,4],[7,5],[2,2]]){
      expect(e.previewLines(single,x,y)).toEqual({count:0,cells:[]});
    }
    e.over=true;expect(e.previewLines(single,7,4)).toEqual({count:0,cells:[]});
  });
  it('previews lines using the current held and rotated piece, without spending its charge',()=>{
    const e=testEngine();almostRow(e,4);almostRow(e,5);
    e.kept={color:1,cells:[{x:0,y:0},{x:1,y:0}]};e.rotateCredits=1;
    expect(e.rotate(KEEP_SLOT)).toBe(true);
    const preview=e.previewLines(e.pieceAt(KEEP_SLOT)!,7,4);
    expect(preview.count).toBe(2);expect(preview.cells).toHaveLength(16);
    expect(e.rotateCredits).toBe(1);expect(e.kept).not.toBeNull();
    expect(e.place(KEEP_SLOT,7,4)?.effects[0].cells).toEqual(preview.cells);
    expect(e.rotateCredits).toBe(0);
  });
  it('refills only when all three pieces have been used',()=>{const e=testEngine();e.place(0,0,0);expect(e.hand[0]).toBeNull();e.place(1,1,0);e.place(2,2,0);expect(e.hand.every(Boolean)).toBe(true);});
  it('spawns a timed box and expires it without deleting the block',()=>{let now=1000;const e=testEngine(()=>0,()=>now);expect(e.place(0,0,0)?.spawned).toBe(true);expect(e.board[0][0]?.chest).toEqual({id:1,expiresAt:21000,durationMs:20000,type:'bomb'});now=21000;expect(e.expire()).toBe(true);expect(e.board[0][0]).toEqual({color:2});});
  it.each([
    [0, 20000, .30], [1000, 18000, .27], [2000, 16000, .24],
    [3000, 14000, .20], [4000, 12000, .16], [5000, 10000, .12], [25000, 10000, .12],
  ])('applies the item chance and duration at score %i', (score,duration,chance)=>{
    const yes=testEngine(()=>chance-.0001);yes.score=score;
    const result=yes.place(0,0,0)!;
    expect(result.spawned).toBe(true);expect(result.spawnedDurationMs).toBe(duration);
    expect(yes.board[0][0]?.chest?.durationMs).toBe(duration);
    expect(yes.board[0][0]?.chest?.expiresAt).toBe(1000+duration);
    const no=testEngine(()=>chance);no.score=score;expect(no.place(0,0,0)?.spawned).toBe(false);
  });
  it('uses the post-move score and never shortens an already spawned item at a threshold',()=>{
    const e=testEngine(()=>0);e.score=980;
    e.place(0,0,0);const first=e.board[0][0]!.chest!;
    expect(first.durationMs).toBe(20000);
    e.place(1,1,0);
    expect(e.score).toBe(1000);expect(e.board[0][1]!.chest!.durationMs).toBe(18000);
    expect(first.durationMs).toBe(20000);expect(first.expiresAt).toBe(21000);
    e.place(2,2,0);expect(e.board.flat().filter(c=>c?.chest)).toHaveLength(2);
  });
  it('chooses the new hand using the score after the final piece and restores the opening tier on reset',()=>{
    const e=testEngine(()=>.925);e.score=4990;e.hand=[single,null,null];
    e.place(0,0,0);expect(e.score).toBe(5000);
    // .925 selects normal at 4,000 but hard at 5,000, exactly one after the cap.
    expect(e.hand.filter(p=>p?.cells.length===3)).toHaveLength(1);
    expect(e.hand.filter(p=>JSON.stringify(p?.cells)===JSON.stringify([{x:1,y:0},{x:2,y:0},{x:0,y:1},{x:1,y:1}]))).toHaveLength(1);
    e.reset();expect(e.score).toBe(0);expect(e.hand.filter(p=>p?.cells.length===3)).toHaveLength(2);
  });
  it('uses the current difficulty when KEEP stores the final tray piece',()=>{
    const e=testEngine(()=>.925);e.score=5000;e.hand=[single,null,null];e.keepCredits=1;
    expect(e.store(0)).toBe(true);expect(e.kept).toBe(single);
    expect(e.hand.filter(p=>p?.cells.length===3)).toHaveLength(1);
    expect(e.hand.filter(p=>JSON.stringify(p?.cells)===JSON.stringify([{x:1,y:0},{x:2,y:0},{x:0,y:1},{x:1,y:1}]))).toHaveLength(1);
  });
  it('does not trigger expired boxes',()=>{const e=testEngine();almostRow(e,4);e.board[4][3]!.chest={id:1,expiresAt:1000,durationMs:20000,type:'bomb'};const r=e.place(0,7,4)!;expect(r.chests).toBe(0);expect(r.effects.map(x=>x.type)).toEqual(['line']);});
  it('triggers bomb and boxes caught in its blast',()=>{const e=testEngine(()=>.2);almostRow(e,4);e.board[4][3]!.chest={id:1,expiresAt:2000,durationMs:20000,type:'bomb'};e.board[3][3]={color:0,chest:{id:2,expiresAt:2000,durationMs:20000,type:'bomb'}};e.board[2][3]={color:1};const r=e.place(0,7,4)!;expect(r.chests).toBe(2);expect(r.effects.map(e=>e.type)).toEqual(['line','bomb','bomb']);expect(e.board[2][3]).toBeNull();});
  it('bomb reaches the full 5×5 area but leaves cells three spaces away',()=>{
    const e=testEngine(()=>.99);almostRow(e,4);e.board[4][3]!.chest={id:1,expiresAt:2000,durationMs:20000,type:'bomb'};
    e.board[2][1]={color:1};e.board[6][5]={color:1};e.board[2][5]={color:1};
    e.board[1][3]={color:2};e.board[2][0]={color:2};e.board[7][3]={color:2};e.board[6][6]={color:2};
    const move=e.place(0,7,4)!;const bomb=move.effects.find(f=>f.type==='bomb')!;
    expect(bomb.cells).toEqual(expect.arrayContaining([{x:1,y:2},{x:5,y:6},{x:5,y:2}]));
    expect(bomb.cells).toHaveLength(3);
    expect(e.board[1][3]).not.toBeNull();expect(e.board[2][0]).not.toBeNull();
    expect(e.board[7][3]).not.toBeNull();expect(e.board[6][6]).not.toBeNull();
  });
  it('clips the wider bomb at the board edge and chains an item two cells away',()=>{
    const e=testEngine(()=>.99);almostRow(e,0);e.board[0][0]!.chest={id:1,expiresAt:2000,durationMs:20000,type:'bomb'};
    e.board[2][2]={color:1,chest:{id:2,expiresAt:2000,durationMs:20000,type:'keep'}};
    e.board[3][0]={color:2};const move=e.place(0,7,0)!;
    expect(move.effects.map(f=>f.type)).toEqual(['line','bomb','keep']);
    expect(e.keepCredits).toBe(1);expect(e.board[3][0]).not.toBeNull();
  });
  it('gravity preserves active boxes, compacts columns and clears new lines',()=>{const e=testEngine(()=>.6);almostRow(e,4);e.board[4][2]!.chest={id:1,expiresAt:2000,durationMs:20000,type:'gravity'};for(let x=0;x<8;x++)e.board[x%3][x]={color:2};e.board[0][0]!.chest={id:2,expiresAt:3000,durationMs:20000,type:'gravity'};const r=e.place(0,7,4)!;expect(r.chests).toBe(2);expect(r.effects.map(e=>e.type)).toContain('gravity');expect(e.board.flat().filter(Boolean)).toHaveLength(0);});
  it('lightning always strikes across a cleared row, including both sides of the item',()=>{
    const e=testEngine(()=>.1);almostRow(e,4);
    e.board[4][2]!.chest={id:1,expiresAt:2000,durationMs:20000,type:'lightning'};
    e.board[0][2]={color:0};e.board[7][2]={color:1};e.board[0][3]={color:2};
    const move=e.place(0,7,4)!;
    expect(move.effects.map(e=>e.type)).toEqual(['line','lightning']);
    expect(move.effects[1].cells).toEqual([{x:2,y:0},{x:2,y:7}]);
    expect(e.board[0][2]).toBeNull();expect(e.board[7][2]).toBeNull();expect(e.board[0][3]).not.toBeNull();
  });
  it('lightning always strikes across a cleared column',()=>{
    const e=testEngine(()=>.99);
    for(let y=0;y<7;y++)e.board[y][3]={color:1};
    e.board[2][3]!.chest={id:1,expiresAt:2000,durationMs:20000,type:'lightning'};
    e.board[2][0]={color:0};e.board[2][7]={color:1};e.board[3][0]={color:2};
    const move=e.place(0,3,7)!;
    expect(move.effects.map(e=>e.type)).toEqual(['line','lightning']);
    expect(move.effects[1].cells).toEqual([{x:0,y:2},{x:7,y:2}]);
    expect(e.board[2][0]).toBeNull();expect(e.board[2][7]).toBeNull();expect(e.board[3][0]).not.toBeNull();
  });
  it('chain-triggered lightning clears both axes once, preserves other cells and chains another item',()=>{
    const e=testEngine(()=>.99);almostRow(e,1);
    e.board[1][1]!.chest={id:1,expiresAt:2000,durationMs:20000,type:'bomb'};
    e.board[3][3]={color:0,chest:{id:2,expiresAt:2000,durationMs:20000,type:'lightning'}};
    e.board[3][7]={color:1,chest:{id:3,expiresAt:2000,durationMs:20000,type:'keep'}};
    e.board[7][3]={color:2};e.board[7][7]={color:3};
    const move=e.place(0,7,1)!;
    expect(move.effects.map(e=>e.type)).toEqual(['line','bomb','lightning','keep']);
    expect(move.effects[2].cells).toEqual([{x:7,y:3},{x:3,y:7}]);
    expect(e.board[3][7]).toBeNull();expect(e.board[7][3]).toBeNull();expect(e.board[7][7]).toEqual({color:3});
    expect(move.chests).toBe(3);expect(move.gained).toBe(220);expect(e.keepCredits).toBe(1);
  });
  it('records lightning even when crossing lines already removed both axes',()=>{
    const e=testEngine(()=>.99);almostRow(e,4);
    // A diagonal two-cell gap filled by an L piece: the item is at the
    // intersection, while the new piece completes both axes.
    e.board[4][7]={color:0,chest:{id:1,expiresAt:2000,durationMs:20000,type:'lightning'}};
    e.board[4][6]=null;
    for(let y=0;y<7;y++)if(y!==5&&y!==4)e.board[y][7]={color:1};
    e.board[7][7]={color:1};
    e.hand[0]={color:2,cells:[{x:0,y:0},{x:0,y:1},{x:1,y:1}]};
    const move=e.place(0,6,4)!;
    expect(move.effects.map(e=>e.type)).toEqual(['line','lightning']);
    expect(move.effects[1].cells).toEqual([]);
  });
  it('determines the visible item type at spawn and never rerolls it at clearing',()=>{
    let random=0;const e=testEngine(()=>random);e.place(0,0,0);expect(e.board[0][0]?.chest?.type).toBe('bomb');
    random=.99;for(let x=1;x<7;x++)e.board[0][x]={color:0};
    expect(e.place(1,7,0)?.effects.map(f=>f.type)).toEqual(['line','bomb']);
  });
  it('records pre-clear and post-gravity snapshots before subsequent lines clear',()=>{
    const e=testEngine();almostRow(e,4);e.board[4][2]!.chest={id:1,expiresAt:2000,durationMs:20000,type:'gravity'};
    for(let x=0;x<8;x++)e.board[x%3][x]={color:x%6};
    const r=e.place(0,7,4)!;const gravity=r.effects[1];
    expect(r.initialBoard[4].every(Boolean)).toBe(true);
    expect(r.effects[0].board[4].every(c=>!c)).toBe(true);
    expect(gravity.falls).toHaveLength(8);expect(gravity.falls?.every(f=>f.to.y===7)).toBe(true);
    expect(gravity.board[7].every(Boolean)).toBe(true);expect(r.effects[2].type).toBe('line');
    expect(e.board[7].every(c=>!c)).toBe(true);
  });
  it('earns KEEP through a cleared visible item, stores only one piece and uses it once',()=>{
    const e=testEngine();almostRow(e,4);e.board[4][2]!.chest={id:1,expiresAt:2000,durationMs:20000,type:'keep'};
    expect(e.store(1)).toBe(false);expect(e.place(0,7,4)?.effects.map(f=>f.type)).toEqual(['line','keep']);
    expect(e.keepCredits).toBe(1);expect(e.store(1)).toBe(true);expect(e.keepCredits).toBe(0);
    expect(e.kept).toBe(single);expect(e.hand[1]).toBeNull();expect(e.store(2)).toBe(false);
    expect(e.place(KEEP_SLOT,-1,0)).toBeNull();expect(e.kept).toBe(single);
    expect(e.place(KEEP_SLOT,0,0)).not.toBeNull();expect(e.kept).toBeNull();
  });
  it('refills the hand when the last tray block is kept and clears all powers on restart',()=>{
    const e=testEngine();e.hand=[null,null,single];e.keepCredits=2;e.rotateCredits=1;
    expect(e.store(2)).toBe(true);expect(e.hand.every(Boolean)).toBe(true);
    expect(e.store(0)).toBe(false);expect(e.keepCredits).toBe(1);
    e.reset();expect([e.kept,e.keepCredits,e.rotateCredits,e.rotation]).toEqual([null,0,0,null]);
  });
  it('grants ROTATE on clearing and consumes one charge only on successful rotated placement',()=>{
    const e=testEngine();almostRow(e,4);e.board[4][2]!.chest={id:1,expiresAt:2000,durationMs:20000,type:'rotate'};
    const long:Piece={color:0,cells:[{x:0,y:0},{x:1,y:0}]};e.hand[1]=long;
    expect(e.rotate(1)).toBe(false);e.place(0,7,4);expect(e.rotateCredits).toBe(1);
    expect(e.rotate(1)).toBe(true);expect(e.pieceAt(1)?.cells).toEqual([{x:0,y:0},{x:0,y:1}]);
    expect(e.place(1,0,7)).toBeNull();expect(e.rotateCredits).toBe(1);
    expect(e.place(1,0,0)).not.toBeNull();expect(e.rotateCredits).toBe(0);expect(e.rotation).toBeNull();
    expect(e.board[1][0]).toEqual({color:0});
  });
  it('allows cycling and cancelling rotation without using a charge',()=>{
    const e=testEngine();e.rotateCredits=1;const p:Piece={color:0,cells:[{x:0,y:0},{x:1,y:0},{x:0,y:1}]};e.hand[0]=p;
    for(let n=0;n<4;n++)expect(e.rotate(0)).toBe(true);
    expect(e.pieceAt(0)).toBe(p);expect(e.rotateCredits).toBe(1);
    e.rotate(0);e.cancelRotation();expect(e.pieceAt(0)).toBe(p);expect(e.rotateCredits).toBe(1);
    expect(rotated(p).cells).toEqual([{x:1,y:0},{x:1,y:1},{x:0,y:0}]);
  });
  it('does not end the game when a held or rotated piece fits, or last tray piece can be stored',()=>{
    const e=testEngine();const long:Piece={color:0,cells:[{x:0,y:0},{x:1,y:0}]};
    e.board=e.board.map(row=>row.map(()=>({color:0})));e.board[0][0]=null;e.board[1][0]=null;
    e.hand=[long,null,null];expect(e.hasMove()).toBe(false);
    e.rotateCredits=1;expect(e.hasMove()).toBe(true);e.rotateCredits=0;
    e.kept=single;expect(e.hasMove()).toBe(true);e.kept=null;
    e.keepCredits=1;expect(e.hasMove()).toBe(true);
  });
  it('detects game over when none of the remaining pieces fit',()=>{const e=testEngine();const long={cells:[{x:0,y:0},{x:1,y:0}],color:0};e.board=e.board.map((row,y)=>row.map((_,x)=>(x+y)%2===0?{color:1}:null));e.hand=[single,long,long];e.place(0,1,0);expect(e.over).toBe(true);});
});
