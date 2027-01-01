export const RULES = {
  size: 8, chestChance: 0.1, chestDurationMs: 10_000, maxChests: 2,
  itemWeights: { bomb: 50, gravity: 30, lightning: 20 },
  cellPoints: 10, linePoints: 100,
} as const;
export type Item = keyof typeof RULES.itemWeights;
export type Point = { x: number; y: number };
export type Chest = { id: number; expiresAt: number };
export type Cell = { color: number; chest?: Chest };
export type Piece = { cells: Point[]; color: number };
export type Board = (Cell | null)[][];
export type Effect = { type: Item | 'line'; at: Point; cells: Point[] };
export type Move = { effects: Effect[]; gained: number; chests: number; spawned: boolean };
const pattern = (s: string): Point[] => s.split('/').flatMap((r,y) => [...r].flatMap((c,x) => c === '#' ? [{x,y}] : []));
const SHAPES = ['#','##','###','####','#####','#/#','#/#/#','#/#/#/#','##/##','###/###','##/##/##','###/###/###','##/#.','##/.#','#./##','.#/##','###/.#.','.#/##/.#','.#./###','##/#./#.','##/.#/.#','###/#..','###/..#','#./##/.#','.##/##.'].map(pattern);
export const emptyBoard = (): Board => Array.from({length:RULES.size},()=>Array<Cell|null>(RULES.size).fill(null));
export const inside = (x:number,y:number) => x>=0 && y>=0 && x<RULES.size && y<RULES.size;
export const bounds = (p:Piece) => ({w: Math.max(...p.cells.map(c=>c.x))+1,h:Math.max(...p.cells.map(c=>c.y))+1});
export class Engine {
  board: Board = emptyBoard();
  hand: (Piece|null)[] = [];
  score = 0; best = 0; over = false;
  private nextChest = 1;
  constructor(private random:()=>number = Math.random, private now:()=>number = Date.now) { this.reset(); }
  reset() { this.board=emptyBoard(); this.score=0; this.over=false; this.nextChest=1; this.refill(); }
  private pick<T>(xs:readonly T[]):T { return xs[Math.min(xs.length-1, Math.floor(this.random()*xs.length))]; }
  private refill() { this.hand = Array.from({length:3},()=>({cells:this.pick(SHAPES).map(c=>({...c})),color:Math.floor(this.random()*6)})); }
  canPlace(p:Piece,x:number,y:number) { return Number.isInteger(x)&&Number.isInteger(y)&&p.cells.every(c=>inside(x+c.x,y+c.y)&&!this.board[y+c.y][x+c.x]); }
  hasMove() { return this.hand.some(p=>p&&this.board.some((row,y)=>row.some((_,x)=>this.canPlace(p,x,y)))); }
  expire(now=this.now()) { let changed=false; for(const row of this.board) for(const cell of row) if(cell?.chest && cell.chest.expiresAt<=now) {delete cell.chest;changed=true;} return changed; }
  private fullLines() {
    const rows=this.board.map((r,i)=>r.every(Boolean)?i:-1).filter(i=>i>=0);
    const cols=this.board[0].map((_,x)=>this.board.every(r=>r[x])?x:-1).filter(i=>i>=0);
    const cells:Point[]=[];
    for(let y=0;y<RULES.size;y++) for(let x=0;x<RULES.size;x++) if(rows.includes(y)||cols.includes(x)) cells.push({x,y});
    return {cells, count:rows.length+cols.length};
  }
  private item():Item { const n=this.random()*100;return n<RULES.itemWeights.bomb?'bomb':n<RULES.itemWeights.bomb+RULES.itemWeights.gravity?'gravity':'lightning'; }
  private fall() { for(let x=0;x<RULES.size;x++){const column=this.board.map(r=>r[x]).filter((v):v is Cell=>v!==null);for(let y=RULES.size-1;y>=0;y--) this.board[y][x]=column.pop()??null;} }
  place(slot:number,x:number,y:number):Move|null {
    this.expire();
    const p=this.hand[slot];
    if(this.over||!p||!this.canPlace(p,x,y)) return null;
    const start=this.score;
    const now=this.now(), effects:Effect[]=[], queue:{at:Point;type:Item}[]=[];
    let chests=0, combo=0;
    for(const c of p.cells) this.board[y+c.y][x+c.x]={color:p.color};
    this.hand[slot]=null; this.score+=p.cells.length*RULES.cellPoints;
    const clear=(cells:Point[],type:Effect['type'],at:Point,lines=0)=>{
      const removed:Point[]=[];
      for(const c of cells){
        if(!inside(c.x,c.y)) continue;
        const cell=this.board[c.y][c.x];
        if(!cell) continue;
        if(cell.chest && cell.chest.expiresAt>now){queue.push({at:{...c},type:this.item()});chests++;}
        this.board[c.y][c.x]=null;removed.push(c);
      }
      if(removed.length){ combo++; this.score+=removed.length*RULES.cellPoints + lines*RULES.linePoints*combo; }
      effects.push({type,at,cells:removed});
    };
    const lines=()=>{const l=this.fullLines();if(l.count)clear(l.cells,'line',l.cells[0],l.count);};
    lines();
    while(queue.length){
      const {at,type}=queue.shift()!;
      if(type==='gravity'){this.fall();effects.push({type,at,cells:[]});lines();continue;}
      const targets:Point[]=[];
      if(type==='bomb') for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) targets.push({x:at.x+dx,y:at.y+dy});
      else {const horizontal=this.random()<0.5;for(let i=0;i<RULES.size;i++)targets.push(horizontal?{x:i,y:at.y}:{x:at.x,y:i});}
      clear(targets,type,at);lines();
    }
    let spawned=false;
    const occupied:Cell[]=this.board.flat().filter((c):c is Cell=>c!==null);
    const available=occupied.filter(c=>!c.chest);
    if(available.length&&occupied.filter(c=>c.chest).length<RULES.maxChests&&this.random()<RULES.chestChance){
      this.pick(available).chest={id:this.nextChest++,expiresAt:now+RULES.chestDurationMs};spawned=true;
    }
    if(this.hand.every(p=>!p)) this.refill();
    this.over=!this.hasMove();this.best=Math.max(this.best,this.score);
    return {effects,gained:this.score-start,chests,spawned};
  }
}
