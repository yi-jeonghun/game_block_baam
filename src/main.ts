import Phaser from 'phaser';
import { Engine, RULES, KEEP_SLOT, bounds, type Piece, type Point, type Move, type Board, type Cell, type Item, type Effect } from './engine';
import { snapAnchor, touchDragAnchor, TOUCH_DRAG } from './drag';
import { SoundEffects } from './sound';
import './style.css';

const W=420,H=535,C=48,BX=18,BY=12,TRAY=423;
const SLOT_W=99,SLOT_X=12,SLOT_GAP=3;
const GRID={x:BX,y:BY,cell:C,size:RULES.size};
const palette=[0x42b9eb,0xffa64e,0xab82f4,0x3acda8,0xf76c9e,0xe9cd57];
const engine=new Engine();
const sound=new SoundEffects(()=>updateSoundButton());
try{engine.best=Number(localStorage.getItem('block-baam.best'))||0;}catch{}
const $=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const score=$('score'),best=$('best'),notice=$('notice');
const modal=$<HTMLDialogElement>('modal'), cancel=$<HTMLButtonElement>('modal-cancel'), confirm=$<HTMLButtonElement>('modal-confirm');
const rotateButton=$<HTMLButtonElement>('rotate');
const soundButton=$<HTMLButtonElement>('sound');
function updateSoundButton(){
  soundButton.textContent=!sound.isEnabled?'🔇':sound.isAvailable?'🔊':'🔈';
  soundButton.setAttribute('aria-pressed',String(sound.isEnabled));
  soundButton.setAttribute('aria-label','Sound effects');
  soundButton.title=!sound.isEnabled?'Sound off':sound.isAvailable?'Sound on':'Tap to enable sound';
}
updateSoundButton();
soundButton.onclick=()=>{
  if(!sound.isEnabled||!sound.isAvailable){
    sound.setEnabled(true);sound.play('select');
  }else sound.setEnabled(false);
  updateSoundButton();
};
function unlockSound(event:Event){
  // Keep the explicit sound-toggle click separate from the global gesture
  // handler: otherwise it could unlock and immediately mute on the same tap.
  if(event.target instanceof Node&&soundButton.contains(event.target))return;
  if(event.type==='pointerdown'&&(event as PointerEvent).pointerType!=='mouse')return;
  sound.unlock();
}
for(const event of ['pointerdown','pointerup','touchend','click','keydown']){
  window.addEventListener(event,unlockSound,{capture:true,passive:true});
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)sound.pause();});

let dialogAction=()=>{};
function dialog(title:string,body:string,action:string,fn:()=>void,allowCancel=true){
  $('modal-title').textContent=title;$('modal-body').textContent=body;confirm.textContent=action;
  cancel.hidden=!allowCancel;dialogAction=fn;if(!modal.open)modal.showModal();
}
confirm.onclick=()=>{modal.close();dialogAction();};cancel.onclick=()=>modal.close();
modal.addEventListener('cancel',e=>{if(engine.over)e.preventDefault();});
function hud(){score.textContent=engine.score.toLocaleString();best.textContent=engine.best.toLocaleString();try{localStorage.setItem('block-baam.best',String(engine.best));}catch{}}
let noticeTimer: ReturnType<typeof setTimeout>|undefined;
function announce(message:string){
  notice.textContent=message;clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>{notice.textContent='PLACE. MATCH. BAAM!';},3000);
}
class Puzzle extends Phaser.Scene{
  private art!:Phaser.GameObjects.Graphics;
  private keepLabel!:Phaser.GameObjects.Text;
  private displayBoard:Board|null=null;
  private effectObjects:Phaser.GameObjects.GameObject[]=[];
  private busy=false;
  private selected=-1;
  private drag:{slot:number;id:number;startX:number;startY:number;moved:boolean}|null=null;
  private hover:Point|null=null;
  private chestTimer: ReturnType<typeof setTimeout>|undefined;

  private wakeFrame=0;
  private touch=false;
  create(){
    this.art=this.add.graphics();
    this.keepLabel=this.add.text(SLOT_X+3*SLOT_W+(SLOT_W-SLOT_GAP)/2,TRAY+11,'KEEP',{fontFamily:'Arial',fontSize:'12px',fontStyle:'bold',color:'#ffcf75'}).setOrigin(.5,0);
    this.input.on('pointerdown',this.down,this);
    this.input.on('pointermove',this.move,this);
    this.input.on('pointerup',this.up,this);
    this.input.on('pointerupoutside',this.abort,this);
    this.game.canvas.addEventListener('pointercancel',()=>this.abort());
    this.game.canvas.addEventListener('touchcancel',()=>this.abort());
    this.game.canvas.addEventListener('contextmenu',e=>e.preventDefault());
    window.addEventListener('blur',()=>this.abort());
    // Rendering is demand-driven. Input callbacks run independently of the
    // Phaser frame loop, so paint() can request a frame even while it sleeps.
    this.game.events.on(Phaser.Core.Events.POST_RENDER,()=>{
      if(document.hidden||(!this.drag&&!this.busy))this.game.loop.sleep();
    });
    const refresh=()=>{if(!document.hidden){engine.expire();this.paint();}};
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){
        this.abort();clearTimeout(this.chestTimer);this.chestTimer=undefined;
        cancelAnimationFrame(this.wakeFrame);this.wakeFrame=0;this.game.loop.sleep();
      }else refresh();
    });
    // ScaleManager normally checks the parent size in the game loop.
    // Wake it for resizing/orientation changes even when the board is idle.
    window.addEventListener('resize',()=>this.wake());
    window.visualViewport?.addEventListener('resize',()=>this.wake());
    if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>this.wake()).observe($('game'));
    this.game.canvas.addEventListener('webglcontextrestored',()=>this.wake());
    $('restart').onclick=()=>dialog('Start over?','Your best score will be kept.','Restart',()=>this.restart());
    $('help').onclick=()=>dialog('How to play','Drag a block onto the grid, or tap a piece then tap the board. Fill an entire row or column to clear it.\n\nItem symbols last 20 seconds at first, decreasing to 10 seconds as your score rises. Clear their line to trigger the displayed effect; items can chain!\n\nKEEP: select a tray piece and tap KEEP, or drag it into KEEP. Retrieve it like any other piece. ROTATE: select a piece, then tap ROTATE to turn it 90°. The charge is used when you place the rotated piece.','Got it',()=>{},false);
    rotateButton.onclick=()=>{
      if(this.busy||modal.open||engine.over)return;
      if(this.selected<0||!engine.pieceAt(this.selected)){announce('SELECT A BLOCK TO ROTATE');return;}
      if(engine.rotate(this.selected)){sound.play('select');this.hover=null;this.paint();}
    };
    hud();this.paint();
  }
  private wake(){
    if(document.hidden||!this.game.loop.started||this.game.loop.running||this.wakeFrame)return;
    // Defer to avoid stepping Phaser in the middle of a native input callback.
    this.wakeFrame=requestAnimationFrame(()=>{
      this.wakeFrame=0;
      if(!document.hidden&&!this.game.loop.running){
        this.game.loop.resetDelta();
        this.game.loop.wake();
      }
    });
  }
  private scheduleChestTick(){
    clearTimeout(this.chestTimer);this.chestTimer=undefined;
    if(document.hidden)return;
    const now=Date.now();
    let next=Infinity;
    for(const row of engine.board)for(const cell of row){
      if(cell?.chest)next=Math.min(next,cell.chest.expiresAt-now);
    }
    if(Number.isFinite(next))this.chestTimer=setTimeout(()=>{
      this.chestTimer=undefined;
      if(!document.hidden){engine.expire();this.paint();}
    },Math.max(0,Math.min(125,next)));
  }
  private restart(){this.time.removeAllEvents();this.tweens.killAll();this.effectObjects.forEach(o=>o.destroy());this.effectObjects=[];this.busy=false;this.displayBoard=null;engine.reset();clearTimeout(this.chestTimer);this.chestTimer=undefined;this.abort();this.selected=-1;hud();announce('PLACE. MATCH. BAAM!');this.paint();}
  private abort(){this.drag=null;this.hover=null;if(this.art)this.paint();}
  private slotAt(x:number,y:number){const i=Math.floor((x-SLOT_X)/SLOT_W);return y>=TRAY&&y<=H&&i>=0&&i<=KEEP_SLOT?i:-1;}
  private dragAnchor(piece:Piece,drag:{startX:number;startY:number},p:Phaser.Input.Pointer):Point|null{
    const current={x:p.x,y:p.y};
    return this.touch?touchDragAnchor(piece,{x:drag.startX,y:drag.startY},current,GRID):snapAnchor(piece,current,GRID);
  }
  private down(p:Phaser.Input.Pointer){
    if(modal.open||engine.over||this.drag||this.busy)return;
    const slot=this.slotAt(p.x,p.y);
    if(slot===KEEP_SLOT&&!engine.kept){
      if(engine.canKeep(this.selected))this.store(this.selected);
      else if(engine.keepCredits)announce('SELECT A BLOCK TO KEEP');
      else announce('COLLECT A KEEP ITEM');
      return;
    }
    if(slot>=0&&engine.pieceAt(slot)){
      if(this.selected!==slot)engine.cancelRotation();
      if(this.selected!==slot)sound.play('select');
      this.selected=slot;this.touch=!!p.wasTouch;
      this.drag={slot,id:p.id,startX:p.x,startY:p.y,moved:false}; this.paint();return;
    }
    if(this.selected>=0&&p.x>=BX&&p.x<BX+8*C&&p.y>=BY&&p.y<BY+8*C){
      const piece=engine.pieceAt(this.selected);if(piece){const a=snapAnchor(piece,{x:p.x,y:p.y},GRID);this.commit(this.selected,a);}
    }
  }
  private move(p:Phaser.Input.Pointer){
    if(!this.drag||p.id!==this.drag.id)return;
    const d=this.drag;const wasMoved=d.moved;if(Math.hypot(p.x-d.startX,p.y-d.startY)>(this.touch?TOUCH_DRAG.threshold:7))d.moved=true;
    if(!d.moved)return;
    const piece=engine.pieceAt(d.slot);if(!piece)return;
    // Apply the same touch projection for preview and release.
    const next=this.dragAnchor(piece,d,p);
    if(wasMoved&&next?.x===this.hover?.x&&next?.y===this.hover?.y)return;
    this.hover=next;this.paint();
  }
  private up(p:Phaser.Input.Pointer){
    if(!this.drag||p.id!==this.drag.id)return;
    const d=this.drag;const piece=engine.pieceAt(d.slot);this.drag=null;
    if(d.moved&&this.slotAt(p.x,p.y)===KEEP_SLOT&&engine.canKeep(d.slot)){this.store(d.slot);return;}
    if(d.moved&&piece){const a=this.dragAnchor(piece,d,p);this.hover=null;if(a)this.commit(d.slot,a);else this.paint();}
    else{this.hover=null;this.paint();}
  }
  private store(slot:number){
    if(!engine.store(slot))return;
    this.selected=-1;this.hover=null;this.drag=null;
    sound.play('select');announce('BLOCK KEPT!');this.paint();this.finishGameOver();
  }
  private finishGameOver(){
    if(engine.over){sound.play('gameOver');dialog('Game over',`Score: ${engine.score.toLocaleString()}\nBest: ${engine.best.toLocaleString()}`,'Play again',()=>this.restart(),false);}
  }
  private commit(slot:number,a:Point){
    const result=engine.place(slot,a.x,a.y);
    if(!result){sound.play('invalid');announce('Try an open space');this.paint();return;}
    sound.play('place');this.selected=-1;this.hover=null;hud();
    if(result.effects.length){
      this.busy=true;this.displayBoard=result.initialBoard;this.paint();
      this.time.delayedCall(75,()=>this.animate(result,0));this.wake();
    }else this.endMove(result);
  }
  private endMove(result:Move){
    this.displayBoard=null;this.busy=false;this.paint();
    if(result.spawnedDurationMs!==undefined){sound.play('spawn');if(!result.effects.length)announce('ITEM!  '+(result.spawnedDurationMs/1000)+'s');}
    if(!result.effects.length&&!result.spawned)announce('+'+result.gained);
    if(result.chests>1)announce('MEGA BAAM! ×'+result.chests);
    this.finishGameOver();
  }
  private track<T extends Phaser.GameObjects.GameObject>(o:T):T{this.effectObjects.push(o);return o;}
  private dispose(o:Phaser.GameObjects.GameObject){this.effectObjects=this.effectObjects.filter(x=>x!==o);o.destroy();}
  private animate(result:Move,index:number){
    const e=result.effects[index];
    if(!e){this.endMove(result);return;}
    const next=()=>this.animate(result,index+1);
    sound.play(e.type==='keep'||e.type==='rotate'?'spawn':e.type);
    if(e.type==='gravity'){announce('GRAVITY BAAM!');this.gravity(e,next);return;}
    this.displayBoard=e.board;this.paint();
    if(e.type==='keep'||e.type==='rotate'){
      announce(e.type==='keep'?'KEEP UNLOCKED!':'ROTATE UNLOCKED!');
      const label=this.track(this.add.text(BX+(e.at.x+.5)*C,BY+(e.at.y+.5)*C,e.type.toUpperCase()+' +1',{fontFamily:'Arial',fontSize:'22px',fontStyle:'bold',color:'#ffdf85',stroke:'#13263c',strokeThickness:5}).setOrigin(.5).setDepth(6));
      this.tweens.add({targets:label,y:label.y-24,alpha:0,duration:360,onComplete:()=>this.dispose(label)});
      this.time.delayedCall(380,next);return;
    }
    announce(e.type==='line'?'BAAM!  +'+result.gained:e.type.toUpperCase()+' BAAM!');
    for(const c of e.cells){
      const flash=this.track(this.add.rectangle(BX+(c.x+.5)*C,BY+(c.y+.5)*C,C-5,C-5,e.type==='line'?0xb9faff:0xffd57f,.9).setDepth(4));
      this.tweens.add({targets:flash,alpha:0,scale:1.15,duration:190,onComplete:()=>this.dispose(flash)});
    }
    if(e.type==='bomb')this.cameras.main.shake(120,.006);
    this.time.delayedCall(220,next);
  }
  private gravity(e:Effect,next:()=>void){
    const falls=e.falls??[];
    const board=(this.displayBoard??engine.board).map(row=>[...row]);
    for(const f of falls)board[f.from.y][f.from.x]=null;
    this.displayBoard=board;this.paint();
    const moving:Phaser.GameObjects.Graphics[]=[];
    for(const f of falls){
      const g=this.track(this.add.graphics().setDepth(3));
      this.drawCell(g,0,0,f.cell,Date.now());
      g.setPosition(BX+f.from.x*C+2,BY+f.from.y*C+2);moving.push(g);
      this.tweens.add({targets:g,y:BY+f.to.y*C+2,duration:180+Math.sqrt(f.to.y-f.from.y)*115,ease:'Quad.easeIn'});
    }
    const duration=falls.length?Math.max(...falls.map(f=>180+Math.sqrt(f.to.y-f.from.y)*115)):160;
    this.time.delayedCall(duration+30,()=>{
      moving.forEach(g=>this.dispose(g));this.displayBoard=e.board;this.paint();
      if(falls.length){sound.play('place');this.cameras.main.shake(75,.002);}
      this.time.delayedCall(100,next);
    });
  }
  private tile(x:number,y:number,size:number,color:number,alpha=1,g=this.art){
    const r=Math.max(2,size*.13);
    g.fillStyle(0x080f1b,.55*alpha);g.fillRoundedRect(x,y+2,size,size,r);
    g.fillStyle(color,alpha);g.fillRoundedRect(x,y,size,size,r);
    g.fillStyle(0xffffff,.23*alpha);g.fillRoundedRect(x+size*.09,y+size*.08,size*.82,size*.17,r*.5);
    g.fillStyle(0x000000,.12*alpha);g.fillRoundedRect(x+size*.08,y+size*.77,size*.84,size*.15,r*.5);
    g.lineStyle(1,0xffffff,.2*alpha);g.strokeRoundedRect(x+.5,y+.5,size-1,size-1,r);
  }
  private icon(g:Phaser.GameObjects.Graphics,type:Item,x:number,y:number,alpha:number){
    g.fillStyle(0x111e30,.88);g.fillCircle(x,y,15);
    g.fillStyle(0xffefbc,alpha);g.lineStyle(3,0xffefbc,alpha);
    if(type==='bomb'){
      g.fillCircle(x-2,y+3,7);g.lineBetween(x+2,y-3,x+7,y-9);g.lineBetween(x+7,y-9,x+10,y-6);
      g.lineStyle(2,0xffa44e,alpha);g.lineBetween(x+8,y-10,x+11,y-13);
    }else if(type==='gravity'){
      g.fillRect(x-3,y-10,6,14);g.fillTriangle(x-9,y+1,x+9,y+1,x,y+11);
    }else if(type==='lightning'){
      g.fillPoints([{x:x+1,y:y-12},{x:x-9,y:y+1},{x:x-1,y:y+1},{x:x-4,y:y+12},{x:x+10,y:y-3},{x:x+2,y:y-3}],true);
    }else if(type==='keep'){
      g.fillPoints([{x:x-8,y:y-10},{x:x+8,y:y-10},{x:x+8,y:y+11},{x,y:y+5},{x:x-8,y:y+11}],true);
    }else{
      g.beginPath();g.arc(x,y,8,-Math.PI*.22,Math.PI*1.42,false);g.strokePath();
      g.fillTriangle(x+9,y-9,x+12,y+1,x+2,y-1);
    }
  }
  private drawCell(g:Phaser.GameObjects.Graphics,px:number,py:number,cell:Cell,now:number){
    this.tile(px,py,C-4,palette[cell.color],1,g);
    const item=cell.chest;if(!item||item.expiresAt<=now)return;
    const left=item.expiresAt-now;
    this.icon(g,item.type,px+22,py+19,left<3000&&Math.floor(now/250)%2===0?.55:1);
    g.fillStyle(0x1b1722);g.fillRoundedRect(px+5,py+35,34,5,2);
    g.fillStyle(left<3000?0xff655e:0xffe17e);
    g.fillRoundedRect(px+5,py+35,34*Math.min(1,left/item.durationMs),5,2);
  }
  private paint(){
    engine.expire();
    const g=this.art;g.clear();
    g.fillStyle(0x0a1220);g.fillRoundedRect(BX-7,BY-7,8*C+14,8*C+14,13);
    g.lineStyle(1.5,0x425d79);g.strokeRoundedRect(BX-7,BY-7,8*C+14,8*C+14,13);
    const now=Date.now(),board=this.displayBoard??engine.board;
    for(let y=0;y<8;y++)for(let x=0;x<8;x++){
      const px=BX+x*C+2,py=BY+y*C+2,cell=board[y][x];
      g.fillStyle(0x1c2b40);g.fillRoundedRect(px,py,C-4,C-4,6);
      if(cell)this.drawCell(g,px,py,cell,now);
    }
    for(let i=0;i<=KEEP_SLOT;i++){
      const p=engine.pieceAt(i),x=SLOT_X+i*SLOT_W,w=SLOT_W-SLOT_GAP,keep=i===KEEP_SLOT;
      const available=keep&&(engine.keepCredits>0||engine.kept!==null);
      g.fillStyle(i===this.selected?0x2d435d:available?0x224b4b:0x172539);g.fillRoundedRect(x,TRAY,w,103,12);
      g.lineStyle(i===this.selected||available?2:1,i===this.selected||available?0xffcf75:0x32465d);g.strokeRoundedRect(x,TRAY,w,103,12);
      if(keep){
        this.keepLabel.setText(engine.kept?'KEEP':engine.keepCredits?'KEEP ×'+engine.keepCredits:'KEEP · LOCKED')
          .setColor(available?'#ffcf75':'#8195aa').setFontSize(available?12:11);
        if(!p&&engine.keepCredits)this.icon(g,'keep',x+w/2,TRAY+57,1);
        if(!p&&!engine.keepCredits){
          g.lineStyle(2,0x8195aa);g.strokeCircle(x+w/2,TRAY+49,7);
          g.fillStyle(0x8195aa);g.fillRoundedRect(x+w/2-9,TRAY+49,18,15,3);
        }
      }
      if(!p)continue;
      const {w:pw,h}=bounds(p),size=Math.min(25,(w-10)/pw,(keep?66:86)/h);
      for(const c of p.cells)this.tile(x+(w-pw*size)/2+c.x*size+1,TRAY+(keep?16:0)+(103-(keep?16:0)-h*size)/2+c.y*size+1,size-2,palette[p.color],this.drag?.slot===i&&this.drag.moved?.34:1);
    }
    rotateButton.textContent='↻ ROTATE '+engine.rotateCredits;
    rotateButton.disabled=this.busy||!engine.rotateCredits||engine.over;
    rotateButton.classList.toggle('charged',engine.rotateCredits>0);
    if(this.hover&&this.selected>=0){
      const p=engine.pieceAt(this.selected);if(p){
        const valid=engine.canPlace(p,this.hover.x,this.hover.y);
        for(const c of p.cells){const x=this.hover.x+c.x,y=this.hover.y+c.y;if(x>=0&&y>=0&&x<8&&y<8)this.tile(BX+x*C+2,BY+y*C+2,C-4,valid?palette[p.color]:0xff5264,valid?.78:.55);}
      }
    }
    if(this.chestTimer===undefined)this.scheduleChestTick();
    this.wake();
  }

}
new Phaser.Game({type:Phaser.AUTO,parent:'game',width:W,height:H,transparent:true,scene:Puzzle,scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},render:{antialias:true},fps:{limit:navigator.maxTouchPoints>0?30:60},input:{activePointers:2},audio:{noAudio:true}});
