import { difficultyAt, dealPatterns, ITEM_WEIGHTS, MAX_ACTIVE_ITEMS, BOMB_RADIUS } from './difficulty';

export const RULES = {
  size: 8,
  cellPoints: 10, linePoints: 100,
} as const;
export type Item = keyof typeof ITEM_WEIGHTS;
export type Point = { x: number; y: number };
export type Chest = { id: number; expiresAt: number; durationMs: number; type: Item };
export type Cell = { color: number; chest?: Chest };
export type Piece = { cells: Point[]; color: number };
export type Board = (Cell | null)[][];
export type LinePreview = { cells: Point[]; count: number };
export type Fall = { from: Point; to: Point; cell: Cell };
export type Effect = { type: Item | 'line'; at: Point; cells: Point[]; board: Board; falls?: Fall[] };
export type Move = { effects: Effect[]; initialBoard: Board; gained: number; chests: number; spawned: boolean; spawnedDurationMs?: number };
export const KEEP_SLOT = 3;
const pattern = (s: string): Point[] => s.split('/').flatMap((r,y) => [...r].flatMap((c,x) => c === '#' ? [{x,y}] : []));
export const emptyBoard = (): Board => Array.from({length:RULES.size},()=>Array<Cell|null>(RULES.size).fill(null));
export const inside = (x:number,y:number) => x>=0 && y>=0 && x<RULES.size && y<RULES.size;
export const bounds = (p:Piece) => ({w: Math.max(...p.cells.map(c=>c.x))+1,h:Math.max(...p.cells.map(c=>c.y))+1});
const copyCell = (c:Cell):Cell => ({...c,...(c.chest?{chest:{...c.chest}}:{})});
const snapshot = (board:Board):Board => board.map(row=>row.map(c=>c?copyCell(c):null));
export function rotated(p:Piece):Piece {
  const {h}=bounds(p);
  return {color:p.color,cells:p.cells.map(c=>({x:h-1-c.y,y:c.x}))};
}
export class Engine {
  board: Board = emptyBoard();
  hand: (Piece|null)[] = [];
  kept: Piece|null = null;
  keepCredits=0;
  rotateCredits=0;
  rotation: {slot:number;piece:Piece;turns:number}|null=null;
  score = 0; best = 0; over = false;
  private nextChest = 1;
  constructor(private random:()=>number = Math.random, private now:()=>number = Date.now) { this.reset(); }
  reset() {
    this.board=emptyBoard();this.score=0;this.over=false;this.nextChest=1;
    this.kept=null;this.keepCredits=0;this.rotateCredits=0;this.rotation=null;this.refill();
  }
  private pick<T>(xs:readonly T[]):T { return xs[Math.min(xs.length-1, Math.floor(this.random()*xs.length))]; }
  private refill() { this.hand = dealPatterns(this.score,this.random).map(shape=>({cells:pattern(shape),color:Math.floor(this.random()*6)})); }
  private original(slot:number) {return slot===KEEP_SLOT?this.kept:this.hand[slot]??null;}
  pieceAt(slot:number) {return this.rotation?.slot===slot?this.rotation.piece:this.original(slot);}
  cancelRotation(){this.rotation=null;}
  rotate(slot:number){
    const p=this.pieceAt(slot);
    if(this.over||!p||!this.rotateCredits)return false;
    const turns=this.rotation?.slot===slot?this.rotation.turns+1:1;
    this.rotation=turns===4?null:{slot,piece:rotated(p),turns};
    return true;
  }
  canKeep(slot:number){return !this.over&&this.keepCredits>0&&!this.kept&&slot>=0&&slot<3&&!!this.hand[slot];}
  store(slot:number){
    if(!this.canKeep(slot))return false;
    // A preview rotation is free until placed on the board. Storing keeps the original.
    this.kept=this.hand[slot];this.hand[slot]=null;this.keepCredits--;this.cancelRotation();
    if(this.hand.every(p=>!p))this.refill();
    this.over=!this.hasMove();return true;
  }
  canPlace(p:Piece,x:number,y:number) { return Number.isInteger(x)&&Number.isInteger(y)&&p.cells.every(c=>inside(x+c.x,y+c.y)&&!this.board[y+c.y][x+c.x]); }
  private fits(p:Piece){return this.board.some((row,y)=>row.some((_,x)=>this.canPlace(p,x,y)));}
  hasMove() {
    for(const original of [...this.hand,this.kept]){
      if(!original)continue;
      if(this.fits(original))return true;
      if(this.rotateCredits){
        let p=original;
        for(let i=0;i<3;i++){p=rotated(p);if(this.fits(p))return true;}
      }
    }
    // Storing the final tray piece deals a fresh hand, even if that piece cannot fit.
    return this.keepCredits>0&&!this.kept&&this.hand.filter(Boolean).length===1;
  }
  expire(now=this.now()) { let changed=false; for(const row of this.board) for(const cell of row) if(cell?.chest && cell.chest.expiresAt<=now) {delete cell.chest;changed=true;} return changed; }
  // One line detector serves both the read-only preview and real clearing.
  private fullLines(occupied=(x:number,y:number)=>!!this.board[y][x]):LinePreview {
    const rows:number[]=[],cols:number[]=[],cells:Point[]=[];
    for(let i=0;i<RULES.size;i++){
      let row=true,col=true;
      for(let j=0;j<RULES.size;j++){
        if(row&&!occupied(j,i))row=false;
        if(col&&!occupied(i,j))col=false;
        if(!row&&!col)break;
      }
      if(row)rows.push(i);if(col)cols.push(i);
    }
    for(let y=0;y<RULES.size;y++)for(let x=0;x<RULES.size;x++){
      if(rows.includes(y)||cols.includes(x))cells.push({x,y});
    }
    return {cells,count:rows.length+cols.length};
  }
  /** Predict only the immediately completed rows/columns, without changing
   * board, items, timers, score, hand, rotations, or the random sequence. */
  previewLines(p:Piece,x:number,y:number):LinePreview {
    if(this.over||!this.canPlace(p,x,y))return {cells:[],count:0};
    const added=new Set(p.cells.map(c=>(y+c.y)*RULES.size+x+c.x));
    return this.fullLines((cx,cy)=>!!this.board[cy][cx]||added.has(cy*RULES.size+cx));
  }
  private item():Item {
    let n=this.random()*100;
    for(const [type,weight] of Object.entries(ITEM_WEIGHTS) as [Item,number][]){
      n-=weight;if(n<0)return type;
    }
    return 'rotate';
  }
  private fall():Fall[] {
    const falls:Fall[]=[];
    for(let x=0;x<RULES.size;x++){
      let dest=RULES.size-1;
      for(let y=RULES.size-1;y>=0;y--){
        const cell=this.board[y][x];if(!cell)continue;
        if(y!==dest){
          this.board[dest][x]=cell;this.board[y][x]=null;
          falls.push({from:{x,y},to:{x,y:dest},cell:copyCell(cell)});
        }
        dest--;
      }
    }
    return falls;
  }
  place(slot:number,x:number,y:number):Move|null {
    this.expire();
    const p=this.pieceAt(slot);
    if(this.over||!p||!this.canPlace(p,x,y)) return null;
    const start=this.score;
    const now=this.now(), effects:Effect[]=[], queue:{at:Point;type:Item}[]=[];
    let chests=0, combo=0;
    for(const c of p.cells) this.board[y+c.y][x+c.x]={color:p.color};
    if(this.rotation?.slot===slot)this.rotateCredits--;
    this.cancelRotation();
    if(slot===KEEP_SLOT)this.kept=null;else this.hand[slot]=null;
    this.score+=p.cells.length*RULES.cellPoints;
    const initialBoard=snapshot(this.board);
    const clear=(cells:Point[],type:Effect['type'],at:Point,lines=0)=>{
      const removed:Point[]=[];
      for(const c of cells){
        if(!inside(c.x,c.y)) continue;
        const cell=this.board[c.y][c.x];
        if(!cell) continue;
        if(cell.chest && cell.chest.expiresAt>now){queue.push({at:{...c},type:cell.chest.type});chests++;}
        this.board[c.y][c.x]=null;removed.push(c);
      }
      if(removed.length){ combo++; this.score+=removed.length*RULES.cellPoints + lines*RULES.linePoints*combo; }
      effects.push({type,at,cells:removed,board:snapshot(this.board)});
    };
    const lines=()=>{const l=this.fullLines();if(l.count)clear(l.cells,'line',l.cells[0],l.count);};
    lines();
    while(queue.length){
      const {at,type}=queue.shift()!;
      if(type==='gravity'){
        const falls=this.fall();effects.push({type,at,cells:[],falls,board:snapshot(this.board)});lines();continue;
      }
      if(type==='keep'||type==='rotate'){
        if(type==='keep')this.keepCredits++;else this.rotateCredits++;
        effects.push({type,at,cells:[],board:snapshot(this.board)});continue;
      }
      const targets:Point[]=[];
      if(type==='bomb') for(let dy=-BOMB_RADIUS;dy<=BOMB_RADIUS;dy++) for(let dx=-BOMB_RADIUS;dx<=BOMB_RADIUS;dx++) targets.push({x:at.x+dx,y:at.y+dy});
      else if(type==='lightning'){
        // Strike the entire row AND column through the item. Include the
        // intersection only once, even when triggered by another item.
        for(let i=0;i<RULES.size;i++){
          targets.push({x:i,y:at.y});
          if(i!==at.y)targets.push({x:at.x,y:i});
        }
      }
      clear(targets,type,at);lines();
    }
    let spawned=false, spawnedDurationMs: number|undefined;
    // Use the score after the complete move, including all line and item combos.
    const difficulty=difficultyAt(this.score);
    const occupied:Cell[]=this.board.flat().filter((c):c is Cell=>c!==null);
    const available=occupied.filter(c=>!c.chest);
    if(available.length&&occupied.filter(c=>c.chest).length<MAX_ACTIVE_ITEMS&&this.random()<difficulty.itemChance/100){
      spawnedDurationMs=difficulty.itemSeconds*1000;
      this.pick(available).chest={id:this.nextChest++,expiresAt:now+spawnedDurationMs,durationMs:spawnedDurationMs,type:this.item()};spawned=true;
    }
    if(this.hand.every(p=>!p)) this.refill();
    this.over=!this.hasMove();this.best=Math.max(this.best,this.score);
    return {effects,initialBoard,gained:this.score-start,chests,spawned,spawnedDurationMs};
  }
}
