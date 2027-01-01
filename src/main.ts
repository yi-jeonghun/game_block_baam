import Phaser from 'phaser';
import { Engine, RULES, bounds, type Piece, type Point, type Move } from './engine';
import { snapAnchor, touchDragAnchor, TOUCH_DRAG } from './drag';
import { SoundEffects } from './sound';
import './style.css';

const W=420,H=535,C=48,BX=18,BY=12,TRAY=423;
const GRID={x:BX,y:BY,cell:C,size:RULES.size};
const palette=[0x42b9eb,0xffa64e,0xab82f4,0x3acda8,0xf76c9e,0xe9cd57];
const engine=new Engine();
const sound=new SoundEffects(()=>updateSoundButton());
try{engine.best=Number(localStorage.getItem('block-baam.best'))||0;}catch{}
const $=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const score=$('score'),best=$('best'),notice=$('notice');
const modal=$<HTMLDialogElement>('modal'), cancel=$<HTMLButtonElement>('modal-cancel'), confirm=$<HTMLButtonElement>('modal-confirm');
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
  private symbols:Phaser.GameObjects.Text[]=[];
  private selected=-1;
  private drag:{slot:number;id:number;startX:number;startY:number;moved:boolean}|null=null;
  private hover:Point|null=null;
  private chestTimer: ReturnType<typeof setTimeout>|undefined;
  private animationRemaining=0;
  private wakeFrame=0;
  private touch=false;
  create(){
    this.art=this.add.graphics();
    for(let i=0;i<RULES.maxChests;i++)this.symbols.push(this.add.text(0,0,'?',{fontFamily:'Arial',fontSize:'19px',fontStyle:'bold',color:'#fff7d3'}).setOrigin(.5).setVisible(false));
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
      if(document.hidden||(!this.drag&&this.animationRemaining<=0))this.game.loop.sleep();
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
    $('help').onclick=()=>dialog('How to play','Drag a block onto the grid, or tap a piece then tap the board. Fill an entire row or column to clear it.\n\nMystery boxes disappear after 10 seconds. Clear their line before time runs out to trigger a bomb, gravity or lightning. Boxes caught in an item effect can chain!','Got it',()=>{},false);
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
  private restart(){engine.reset();clearTimeout(this.chestTimer);this.chestTimer=undefined;this.abort();this.selected=-1;hud();announce('PLACE. MATCH. BAAM!');this.paint();}
  private abort(){this.drag=null;this.hover=null;if(this.art)this.paint();}
  private slotAt(x:number,y:number){const i=Math.floor((x-12)/132);return y>=TRAY&&y<=H&&i>=0&&i<3?i:-1;}
  private dragAnchor(piece:Piece,drag:{startX:number;startY:number},p:Phaser.Input.Pointer):Point|null{
    const current={x:p.x,y:p.y};
    return this.touch?touchDragAnchor(piece,{x:drag.startX,y:drag.startY},current,GRID):snapAnchor(piece,current,GRID);
  }
  private down(p:Phaser.Input.Pointer){
    if(modal.open||engine.over||this.drag)return;
    const slot=this.slotAt(p.x,p.y);
    if(slot>=0&&engine.hand[slot]){
      if(this.selected!==slot)sound.play('select');
      this.selected=slot;this.touch=!!p.wasTouch;
      this.drag={slot,id:p.id,startX:p.x,startY:p.y,moved:false}; this.paint();return;
    }
    if(this.selected>=0&&p.x>=BX&&p.x<BX+8*C&&p.y>=BY&&p.y<BY+8*C){
      const piece=engine.hand[this.selected];if(piece){const a=snapAnchor(piece,{x:p.x,y:p.y},GRID);this.commit(this.selected,a);}
    }
  }
  private move(p:Phaser.Input.Pointer){
    if(!this.drag||p.id!==this.drag.id)return;
    const d=this.drag;const wasMoved=d.moved;if(Math.hypot(p.x-d.startX,p.y-d.startY)>(this.touch?TOUCH_DRAG.threshold:7))d.moved=true;
    if(!d.moved)return;
    const piece=engine.hand[d.slot];if(!piece)return;
    // Apply the same touch projection for preview and release.
    const next=this.dragAnchor(piece,d,p);
    if(wasMoved&&next?.x===this.hover?.x&&next?.y===this.hover?.y)return;
    this.hover=next;this.paint();
  }
  private up(p:Phaser.Input.Pointer){
    if(!this.drag||p.id!==this.drag.id)return;
    const d=this.drag;const piece=engine.hand[d.slot];this.drag=null;
    if(d.moved&&piece){const a=this.dragAnchor(piece,d,p);this.hover=null;if(a)this.commit(d.slot,a);else this.paint();}
    else{this.hover=null;this.paint();}
  }
  private commit(slot:number,a:Point){
    const result=engine.place(slot,a.x,a.y);
    if(!result){sound.play('invalid');announce('Try an open space');this.paint();return;}
    // Keep Phaser's clock alive for all staggered effects and tweens.
    const effectDuration=result.effects.length?result.effects.length*85+600:0;
    this.animationRemaining=Math.max(this.animationRemaining,effectDuration,engine.over?450:0);
    sound.play('place');this.selected=-1;this.hover=null;hud();this.paint();this.animate(result);
    if(engine.over) this.time.delayedCall(350,()=>{if(engine.over){sound.play('gameOver');dialog('Game over',`Score: ${engine.score.toLocaleString()}\nBest: ${engine.best.toLocaleString()}`,'Play again',()=>this.restart(),false);}});
  }
  private animate(result:Move){
    const specials=result.effects.filter(e=>e.type!=='line');
    if(result.chests>1)announce('MEGA BAAM! ×'+result.chests);
    else if(specials.length)announce(specials[0].type.toUpperCase()+' BAAM!');
    else if(result.effects.length)announce('BAAM!  +'+result.gained);
    else if(result.spawned)announce('MYSTERY BOX!  10s');
    else announce('+'+result.gained);
    if(result.spawned){
      if(result.effects.length)this.time.delayedCall(result.effects.length*85+120,()=>sound.play('spawn'));
      else sound.play('spawn');
    }
    for(const [i,e] of result.effects.entries()){
      this.time.delayedCall(i*85,()=>{
        sound.play(e.type);
        for(const c of e.cells){
          const x=BX+(c.x+.5)*C,y=BY+(c.y+.5)*C;
          const flash=this.add.rectangle(x,y,C-5,C-5,e.type==='line'?0xb9faff:0xffd57f,.9).setDepth(4);
          this.tweens.add({targets:flash,alpha:0,scale:1.2,duration:260,onComplete:()=>flash.destroy()});
        }
        if(e.type==='gravity'){
          const arrow=this.add.text(W/2,205,'↓ GRAVITY ↓',{fontFamily:'Arial',fontSize:'31px',fontStyle:'bold',color:'#a8f6ff',stroke:'#13263c',strokeThickness:6}).setOrigin(.5).setDepth(5);
          this.tweens.add({targets:arrow,y:245,alpha:0,duration:520,onComplete:()=>arrow.destroy()});
        }
        if(e.type==='bomb')this.cameras.main.shake(120,.006);
      });
    }
  }
  private tile(x:number,y:number,size:number,color:number,alpha=1){
    const g=this.art,r=Math.max(2,size*.13);
    g.fillStyle(0x080f1b,.55*alpha);g.fillRoundedRect(x,y+2,size,size,r);
    g.fillStyle(color,alpha);g.fillRoundedRect(x,y,size,size,r);
    g.fillStyle(0xffffff,.23*alpha);g.fillRoundedRect(x+size*.09,y+size*.08,size*.82,size*.17,r*.5);
    g.fillStyle(0x000000,.12*alpha);g.fillRoundedRect(x+size*.08,y+size*.77,size*.84,size*.15,r*.5);
    g.lineStyle(1,0xffffff,.2*alpha);g.strokeRoundedRect(x+.5,y+.5,size-1,size-1,r);
  }
  private paint(){
    engine.expire();
    const g=this.art;g.clear();this.symbols.forEach(s=>s.setVisible(false));let chestIndex=0;
    g.fillStyle(0x0a1220);g.fillRoundedRect(BX-7,BY-7,8*C+14,8*C+14,13);
    g.lineStyle(1.5,0x425d79);g.strokeRoundedRect(BX-7,BY-7,8*C+14,8*C+14,13);
    const now=Date.now();
    for(let y=0;y<8;y++)for(let x=0;x<8;x++){
      const px=BX+x*C+2,py=BY+y*C+2,cell=engine.board[y][x];
      g.fillStyle(0x1c2b40);g.fillRoundedRect(px,py,C-4,C-4,6);
      if(cell){
        this.tile(px,py,C-4,palette[cell.color]);
        if(cell.chest){
          g.fillStyle(0x4f3419);g.fillRoundedRect(px+7,py+8,30,25,5);
          g.fillStyle(0xffc959);g.fillRoundedRect(px+8,py+9,28,21,4);
          g.lineStyle(2,0xffe59b);g.strokeRoundedRect(px+8,py+9,28,21,4);
          g.lineStyle(2,0xb77727);g.lineBetween(px+8,py+16,px+36,py+16);
          this.symbols[chestIndex++]?.setText('?').setPosition(px+22,py+20).setVisible(true);
          g.fillStyle(0x1b1722);g.fillRoundedRect(px+5,py+35,34,5,2);
          g.fillStyle(cell.chest.expiresAt-now<3000?0xff655e:0xffe17e);
          g.fillRoundedRect(px+5,py+35,34*Math.max(0,Math.min(1,(cell.chest.expiresAt-now)/RULES.chestDurationMs)),5,2);
        }
      }
    }
    engine.hand.forEach((p,i)=>{
      const x=12+i*132;
      g.fillStyle(i===this.selected?0x2d435d:0x172539);g.fillRoundedRect(x,TRAY,128,103,12);
      g.lineStyle(i===this.selected?2:1,i===this.selected?0xffcf75:0x32465d);g.strokeRoundedRect(x,TRAY,128,103,12);
      if(!p)return;
      const {w,h}=bounds(p),size=Math.min(28,112/w,86/h);
      for(const c of p.cells)this.tile(x+(128-w*size)/2+c.x*size+1,TRAY+(103-h*size)/2+c.y*size+1,size-2,palette[p.color],this.drag?.slot===i&&this.drag.moved?.34:1);
    });
    if(this.hover&&this.selected>=0){
      const p=engine.hand[this.selected];if(p){
        const valid=engine.canPlace(p,this.hover.x,this.hover.y);
        for(const c of p.cells){const x=this.hover.x+c.x,y=this.hover.y+c.y;if(x>=0&&y>=0&&x<8&&y<8)this.tile(BX+x*C+2,BY+y*C+2,C-4,valid?palette[p.color]:0xff5264,valid?.78:.55);}
      }
    }
    if(this.chestTimer===undefined)this.scheduleChestTick();
    this.wake();
  }
  update(_time:number,delta:number){
    this.animationRemaining=Math.max(0,this.animationRemaining-delta);
  }
}
new Phaser.Game({type:Phaser.AUTO,parent:'game',width:W,height:H,transparent:true,scene:Puzzle,scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},render:{antialias:true},fps:{limit:navigator.maxTouchPoints>0?30:60},input:{activePointers:2},audio:{noAudio:true}});
