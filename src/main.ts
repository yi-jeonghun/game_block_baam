import Phaser from 'phaser';
import { Engine, RULES, KEEP_SLOT, bounds, type Piece, type Point, type Move, type Board, type Cell, type Item, type Effect } from './engine';
import { snapAnchor, touchDragAnchor, TOUCH_DRAG } from './drag';
import { SoundEffects } from './sound';
import { trackPowerPress, isPowerTap, isNonPointerClick, type PowerPress } from './power-input';
import { createTile, TILE_COLORS } from './tiles';
import './style.css';

const W=402,H=508,C=48,BX=9,BY=9,TRAY=410,TRAY_H=94;
const SLOT_W=132,SLOT_X=3,SLOT_GAP=4;
const GRID={x:BX,y:BY,cell:C,size:RULES.size};
const palette=TILE_COLORS.map(c=>Number.parseInt(c.slice(1),16));
const engine=new Engine();
const sound=new SoundEffects(()=>updateSoundButton());
try{engine.best=Number(localStorage.getItem('block-baam.best'))||0;}catch{}
const $=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const score=$('score'),best=$('best'),notice=$('notice');
const modal=$<HTMLDialogElement>('modal'), cancel=$<HTMLButtonElement>('modal-cancel'), confirm=$<HTMLButtonElement>('modal-confirm');
const keepButton=$<HTMLButtonElement>('keep'),keepState=$('keep-state'),keepPreview=$('keep-preview');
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
// iOS/webviews without full overscroll-behavior support can otherwise refresh
// when a one-finger swipe starts outside the canvas. Allow help scrolling.
document.addEventListener('touchmove',event=>{
  if(event.touches.length===1&&!modal.open&&event.cancelable)event.preventDefault();
},{passive:false});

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
  private itemArt!:Phaser.GameObjects.Graphics;
  private linePreviewArt!:Phaser.GameObjects.Graphics;
  private linePreviewActive=false;
  private reduceMotion=false;
  private tiles:Phaser.GameObjects.Image[]=[];
  private tileCount=0;
  private tileUrls:string[]=[];
  private keepPreviewKey='';
  private powerPress:(PowerPress&{button:'keep'|'rotate';held:boolean})|null=null;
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
    this.itemArt=this.add.graphics().setDepth(2);
    this.linePreviewArt=this.add.graphics().setDepth(3.5).setVisible(false);
    this.reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    TILE_COLORS.forEach((_,i)=>{
      const gem=createTile(i);this.textures.addCanvas('tile-'+i,gem);this.tileUrls.push(gem.toDataURL());
    });
    this.input.on('pointerdown',this.down,this);
    this.input.on('pointermove',this.move,this);
    this.input.on('pointerup',this.up,this);
    this.input.on('pointerupoutside',(p:Phaser.Input.Pointer)=>{if(this.drag?.id===p.id)this.abort();});
    this.game.canvas.addEventListener('pointercancel',()=>this.abort());
    this.game.canvas.addEventListener('touchcancel',()=>this.abort());
    this.game.canvas.addEventListener('contextmenu',e=>e.preventDefault());
    window.addEventListener('blur',()=>this.abort());
    // Rendering is demand-driven. Input callbacks run independently of the
    // Phaser frame loop, so paint() can request a frame even while it sleeps.
    this.game.events.on(Phaser.Core.Events.POST_RENDER,()=>{
      if(document.hidden||(!this.drag&&!this.powerPress&&!this.busy))this.game.loop.sleep();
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
    $('help').onclick=()=>dialog('How to play','Drag a block onto the grid, or tap a piece then tap the board. Fill an entire row or column to clear it. Completed lines glow while you drag a piece into place.\n\nItem symbols last 20 seconds at first, decreasing to 10 seconds as your score rises. Clear their line to trigger the displayed effect; items can chain!\n\nKEEP: select a tray piece, then tap KEEP above the board. Tap or drag the held piece to place it. BOMB clears a 5×5 area; LIGHTNING clears the entire row and column through its symbol. ROTATE: select a piece, then tap ROTATE to turn it 90°. The charge is used when you place the rotated piece.','Got it',()=>{},false);
    for(const [type,button] of [['keep',keepButton],['rotate',rotateButton]] as const){
      button.addEventListener('pointerdown',e=>this.powerDown(type,button,e));
      button.addEventListener('pointermove',e=>this.powerMove(type,e));
      button.addEventListener('pointerup',e=>this.powerUp(type,button,e));
      for(const event of ['pointercancel','lostpointercapture'] as const){
        button.addEventListener(event,e=>{if(this.powerPress?.button===type&&this.powerPress.id===e.pointerId)this.abort();});
      }
      // Mouse/touch/pen already activate on pointerup. Keep semantic button
      // activation available to keyboard and assistive technology.
      button.onclick=e=>{if(isNonPointerClick(e))this.activatePower(type);};
    }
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
  private abort(){this.drag=null;this.powerPress=null;this.hover=null;if(this.art)this.paint();}
  private slotAt(x:number,y:number){const i=Math.floor((x-SLOT_X)/SLOT_W);return y>=TRAY&&y<=H&&i>=0&&i<3?i:-1;}
  private dragAnchor(piece:Piece,drag:{startX:number;startY:number},p:Phaser.Input.Pointer):Point|null{
    const current={x:p.x,y:p.y};
    return this.touch?touchDragAnchor(piece,{x:drag.startX,y:drag.startY},current,GRID):snapAnchor(piece,current,GRID);
  }
  private select(slot:number){
    if(this.selected!==slot){engine.cancelRotation();sound.play('select');}
    this.selected=slot;
  }
  private activatePower(type:'keep'|'rotate'){
    if(this.busy||modal.open||engine.over||this.drag||this.powerPress)return;
    if(type==='keep'){
      if(engine.kept){this.select(KEEP_SLOT);this.paint();}
      else if(engine.canKeep(this.selected))this.store(this.selected);
      else if(engine.keepCredits)announce('SELECT A BLOCK TO KEEP');
    }else{
      if(!engine.rotateCredits)return;
      if(this.selected<0||!engine.pieceAt(this.selected)){announce('SELECT A BLOCK TO ROTATE');return;}
      if(engine.rotate(this.selected)){sound.play('select');this.hover=null;this.paint();}
    }
  }
  private powerDown(type:'keep'|'rotate',button:HTMLButtonElement,e:PointerEvent){
    if(!e.isPrimary||e.button!==0||button.disabled||this.busy||modal.open||engine.over||this.powerPress)return;
    // A new primary press of the same input type means the previous
    // canvas gesture ended, even if the browser missed its release.
    if(this.drag){
      if(this.touch!==(e.pointerType==='touch'))return;
      this.abort();
    }
    this.powerPress={button:type,id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,held:type==='keep'&&!!engine.kept};
    button.setPointerCapture(e.pointerId);
  }
  private keepAnchor(e:PointerEvent,piece:Piece):Point|null{
    const r=this.game.canvas.getBoundingClientRect();
    const x=(e.clientX-r.left)*W/r.width,y=(e.clientY-r.top)*H/r.height;
    if(x<BX||x>=BX+8*C||y<BY||y>=BY+8*C)return null;
    const a=snapAnchor(piece,{x,y},GRID),{w,h}=bounds(piece);
    return {x:Math.max(0,Math.min(8-w,a.x)),y:Math.max(0,Math.min(8-h,a.y))};
  }
  private powerMove(type:'keep'|'rotate',e:PointerEvent){
    const d=this.powerPress;
    if(!d||d.button!==type||!trackPowerPress(d,e)||!d.moved||!d.held)return;
    const p=engine.pieceAt(KEEP_SLOT);
    if(!p)return;
    const changed=this.selected!==KEEP_SLOT;
    this.select(KEEP_SLOT);
    const next=this.keepAnchor(e,engine.pieceAt(KEEP_SLOT)??p);
    if(!changed&&next?.x===this.hover?.x&&next?.y===this.hover?.y)return;
    this.hover=next;this.paint();
  }
  private powerUp(type:'keep'|'rotate',button:HTMLButtonElement,e:PointerEvent){
    const d=this.powerPress;
    if(!d||d.button!==type||d.id!==e.pointerId)return;
    const tap=isPowerTap(d,e,button.getBoundingClientRect());
    this.powerPress=null;
    if(tap){this.activatePower(type);return;}
    if(d.held&&d.moved){
      this.hover=null;
      if(!this.busy&&!modal.open&&!engine.over&&engine.kept){
        this.select(KEEP_SLOT);
        const p=engine.pieceAt(KEEP_SLOT),a=p&&this.keepAnchor(e,p);
        if(a){this.commit(KEEP_SLOT,a);return;}
      }
      this.paint();
    }
  }
  private down(p:Phaser.Input.Pointer){
    if(p.downElement!==this.game.canvas||modal.open||engine.over||this.drag||this.powerPress||this.busy)return;
    const slot=this.slotAt(p.x,p.y);
    if(slot>=0&&engine.pieceAt(slot)){
      this.select(slot);this.touch=!!p.wasTouch;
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
    const before=this.displayBoard??engine.board;
    this.displayBoard=e.board;this.paint();
    if(e.type==='bomb'){announce('BOMB BAAM!');this.blast(e,before,next);return;}
    if(e.type==='lightning'){announce('LIGHTNING BAAM!');this.lightning(e,before,next);return;}
    if(e.type==='keep'||e.type==='rotate'){
      announce(e.type==='keep'?'KEEP UNLOCKED!':'ROTATE UNLOCKED!');
      const label=this.track(this.add.text(BX+(e.at.x+.5)*C,BY+(e.at.y+.5)*C,e.type.toUpperCase()+' +1',{fontFamily:'Arial',fontSize:'22px',fontStyle:'bold',color:'#ffdf85',stroke:'#13263c',strokeThickness:5}).setOrigin(.5).setDepth(6));
      this.tweens.add({targets:label,y:label.y-24,alpha:0,duration:360,onComplete:()=>this.dispose(label)});
      this.time.delayedCall(380,next);return;
    }
    announce('BAAM!  +'+result.gained);
    for(const c of e.cells){
      const flash=this.track(this.add.rectangle(BX+(c.x+.5)*C,BY+(c.y+.5)*C,C-5,C-5,0xb9faff,.9).setDepth(4));
      this.tweens.add({targets:flash,alpha:0,scale:1.15,duration:190,onComplete:()=>this.dispose(flash)});
    }
    this.time.delayedCall(220,next);
  }
  private blast(e:Effect,before:Board,next:()=>void){
    const x=BX+(e.at.x+.5)*C,y=BY+(e.at.y+.5)*C;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const core=this.track(this.add.circle(x,y,35,0xfff4ce,.95).setDepth(6));
    this.tweens.add({targets:core,scale:2.6,alpha:0,duration:230,ease:'Quad.easeOut',onComplete:()=>this.dispose(core)});
    for(let i=0;i<2;i++){
      const ring=this.track(this.add.circle(x,y,26+i*12,0xffbe48,0).setStrokeStyle(3-i,0xffce77,.9).setDepth(5));
      this.tweens.add({targets:ring,scale:5-i,alpha:0,delay:i*55,duration:360,ease:'Cubic.easeOut',onComplete:()=>this.dispose(ring)});
    }
    this.shatter(e,before,x,y,reduced);
    if(!reduced)this.cameras.main.shake(210,.011);
    this.time.delayedCall(560,next);
  }
  private lightning(e:Effect,before:Board,next:()=>void){
    const x=BX+(e.at.x+.5)*C,y=BY+(e.at.y+.5)*C;
    const reduced=this.reduceMotion;
    // Each arm starts at the item, so the two bolts meet at exactly the
    // same cell. Draw all arms even when an earlier line clear emptied one.
    const arms:Point[][]=[];
    for(const end of [{x:BX,y},{x:BX+8*C,y},{x,y:BY},{x,y:BY+8*C}]){
      const points:Point[]=[{x,y}];
      const dx=end.x-x,dy=end.y-y,length=Math.hypot(dx,dy);
      const steps=Math.max(1,Math.ceil(length/18));
      for(let i=1;i<steps;i++){
        const jag=(i%2===0?-1:1)*(4+Math.random()*6);
        points.push({x:x+dx*i/steps-dy/length*jag,y:y+dy*i/steps+dx/length*jag});
      }
      points.push(end);arms.push(points);
    }
    const bolt=this.track(this.add.graphics().setDepth(5));
    for(const [width,color,alpha] of [[18,0x30aaff,.18],[9,0x65ceff,.65],[4,0xc4f5ff,.95],[2,0xffffff,1]]){
      bolt.lineStyle(width,color,alpha);
      for(const points of arms){
        bolt.beginPath();bolt.moveTo(points[0].x,points[0].y);
        for(const p of points.slice(1))bolt.lineTo(p.x,p.y);
        bolt.strokePath();
      }
    }
    // A local burst, not a full-screen strobe. All effects are finite;
    // the regular demand-driven render loop can sleep after they finish.
    const spark=this.track(this.add.circle(x,y,15,0xe9fbff,.96).setDepth(6));
    this.tweens.add({targets:spark,scale:reduced?1.2:2.8,alpha:0,duration:190,ease:'Quad.easeOut',onComplete:()=>this.dispose(spark)});
    this.tweens.add({targets:bolt,alpha:0,duration:reduced?220:330,ease:'Quad.easeIn',onComplete:()=>this.dispose(bolt)});
    this.shatter(e,before,x,y,reduced,0x97eaff);
    if(!reduced)this.cameras.main.shake(100,.004);
    this.time.delayedCall(560,next);
  }
  private shatter(e:Effect,before:Board,x:number,y:number,reduced:boolean,edge=0xffffff){
    for(const c of e.cells){
      const cx=BX+(c.x+.5)*C,cy=BY+(c.y+.5)*C,color=palette[before[c.y][c.x]?.color??0];
      const base=Math.atan2(cy-y,cx-x);
      for(let i=0;i<(reduced?1:3);i++){
        const a=(cx===x&&cy===y?Math.random()*Math.PI*2:base)+(i-1)*.65+(Math.random()-.5)*.8;
        const size=7+Math.random()*9, distance=35+Math.random()*100;
        const shard=this.track(this.add.triangle(cx,cy,0,0,size,3,size*.35,size,color,.98).setStrokeStyle(1,edge,e.type==='lightning'?.8:.6).setDepth(6));
        shard.setAngle(Math.random()*360);
        this.tweens.add({targets:shard,x:cx+Math.cos(a)*distance,y:cy+Math.sin(a)*distance,angle:shard.angle+180+Math.random()*270,
          alpha:0,scale:.35,duration:420+Math.random()*110,ease:'Cubic.easeOut',onComplete:()=>this.dispose(shard)});
      }
    }
  }
  private gravity(e:Effect,next:()=>void){
    const falls=e.falls??[];
    const board=(this.displayBoard??engine.board).map(row=>[...row]);
    for(const f of falls)board[f.from.y][f.from.x]=null;
    this.displayBoard=board;this.paint();
    const moving:Phaser.GameObjects.Container[]=[];
    for(const f of falls){
      const gem=this.add.image(0,0,'tile-'+f.cell.color).setOrigin(0).setDisplaySize(C-4,C-4);
      const overlay=this.add.graphics();this.drawItem(overlay,0,0,f.cell,Date.now());
      const g=this.track(this.add.container(BX+f.from.x*C+2,BY+f.from.y*C+2,[gem,overlay]).setDepth(3));moving.push(g);
      this.tweens.add({targets:g,y:BY+f.to.y*C+2,duration:180+Math.sqrt(f.to.y-f.from.y)*115,ease:'Quad.easeIn'});
    }
    const duration=falls.length?Math.max(...falls.map(f=>180+Math.sqrt(f.to.y-f.from.y)*115)):160;
    this.time.delayedCall(duration+30,()=>{
      moving.forEach(g=>this.dispose(g));this.displayBoard=e.board;this.paint();
      if(falls.length){sound.play('place');this.cameras.main.shake(75,.002);}
      this.time.delayedCall(100,next);
    });
  }
  private tile(x:number,y:number,size:number,color:number,alpha=1,depth=1){
    const index=this.tileCount++;
    const gem=this.tiles[index]??(this.tiles[index]=this.add.image(0,0,'tile-'+color).setOrigin(0));
    gem.setTexture('tile-'+color).setPosition(x,y).setDisplaySize(size,size).setAlpha(alpha).setDepth(depth).setVisible(true);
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
  private drawItem(g:Phaser.GameObjects.Graphics,px:number,py:number,cell:Cell,now:number){
    const item=cell.chest;if(!item||item.expiresAt<=now)return;
    const left=item.expiresAt-now;
    this.icon(g,item.type,px+22,py+19,left<3000&&Math.floor(now/250)%2===0?.55:1);
    g.fillStyle(0x1b1722);g.fillRoundedRect(px+5,py+35,34,5,2);
    g.fillStyle(left<3000?0xff655e:0xffe17e);
    g.fillRoundedRect(px+5,py+35,34*Math.min(1,left/item.durationMs),5,2);
  }
  private updateKeep(){
    const p=engine.pieceAt(KEEP_SLOT),available=!!p||engine.keepCredits>0;
    const disabled=this.busy||engine.over||!available;
    if(keepButton.disabled!==disabled)keepButton.disabled=disabled;
    keepButton.classList.toggle('charged',available);
    keepButton.classList.toggle('selected',this.selected===KEEP_SLOT&&!!p);
    keepButton.setAttribute('aria-pressed',String(this.selected===KEEP_SLOT&&!!p));
    keepButton.setAttribute('aria-label',p?'Select or drag kept block':engine.keepCredits?'Keep selected block':'KEEP locked');
    const label=p?'KEEP'+(engine.keepCredits?' +'+engine.keepCredits:''):engine.keepCredits?'🔖 KEEP ×'+engine.keepCredits:'KEEP · LOCKED';
    if(keepState.textContent!==label)keepState.textContent=label;
    const key=p?JSON.stringify(p):'empty';
    if(key===this.keepPreviewKey)return;
    this.keepPreviewKey=key;keepPreview.replaceChildren();
    if(!p)return;
    const {w,h}=bounds(p),size=Math.min(15,65/w,38/h);
    keepPreview.style.gridTemplateColumns='repeat('+w+','+size+'px)';
    keepPreview.style.gridTemplateRows='repeat('+h+','+size+'px)';
    for(const c of p.cells){
      const img=document.createElement('img');img.src=this.tileUrls[p.color];img.alt='';
      img.draggable=false;img.style.gridColumn=String(c.x+1);img.style.gridRow=String(c.y+1);keepPreview.append(img);
    }
  }
  private paint(){
    engine.expire();
    const g=this.art;g.clear();this.itemArt.clear();this.tileCount=0;
    this.linePreviewArt.clear().setVisible(false);this.linePreviewActive=false;
    g.fillStyle(0x0a1220);g.fillRoundedRect(BX-7,BY-7,8*C+14,8*C+14,13);
    g.lineStyle(1.5,0x425d79);g.strokeRoundedRect(BX-7,BY-7,8*C+14,8*C+14,13);
    const now=Date.now(),board=this.displayBoard??engine.board;
    for(let y=0;y<8;y++)for(let x=0;x<8;x++){
      const px=BX+x*C+2,py=BY+y*C+2,cell=board[y][x];
      g.fillStyle(0x1c2b40);g.fillRoundedRect(px,py,C-4,C-4,6);
      if(cell){this.tile(px,py,C-4,cell.color);this.drawItem(this.itemArt,px,py,cell,now);}
    }
    for(let i=0;i<3;i++){
      const p=engine.pieceAt(i),x=SLOT_X+i*SLOT_W,w=SLOT_W-SLOT_GAP;
      g.fillStyle(i===this.selected?0x2d435d:0x172539);g.fillRoundedRect(x,TRAY,w,TRAY_H,12);
      g.lineStyle(i===this.selected?2:1,i===this.selected?0xffcf75:0x32465d);g.strokeRoundedRect(x,TRAY,w,TRAY_H,12);
      if(!p)continue;
      const {w:pw,h}=bounds(p),size=Math.min(28,(w-12)/pw,(TRAY_H-12)/h);
      for(const c of p.cells)this.tile(x+(w-pw*size)/2+c.x*size+1,TRAY+(TRAY_H-h*size)/2+c.y*size+1,size-2,p.color,this.drag?.slot===i&&this.drag.moved?.34:1);
    }
    this.updateKeep();
    const rotateLabel='↻ ROTATE '+engine.rotateCredits;
    if(rotateButton.textContent!==rotateLabel)rotateButton.textContent=rotateLabel;
    const rotateDisabled=this.busy||!engine.rotateCredits||engine.over;
    if(rotateButton.disabled!==rotateDisabled)rotateButton.disabled=rotateDisabled;
    rotateButton.classList.toggle('charged',engine.rotateCredits>0);
    if(this.hover&&this.selected>=0){
      const p=engine.pieceAt(this.selected);if(p){
        const valid=engine.canPlace(p,this.hover.x,this.hover.y);
        for(const c of p.cells){const x=this.hover.x+c.x,y=this.hover.y+c.y;if(x>=0&&y>=0&&x<8&&y<8)this.tile(BX+x*C+2,BY+y*C+2,C-4,valid?p.color:6,valid?.78:.55,3);}
        if(valid&&!this.busy){
          const preview=engine.previewLines(p,this.hover.x,this.hover.y);
          if(preview.count){
            this.linePreviewActive=true;this.linePreviewArt.setVisible(true).setAlpha(this.reduceMotion?.8:1);
            for(const c of preview.cells){
              const x=BX+c.x*C+2,y=BY+c.y*C+2;
              this.linePreviewArt.fillStyle(0xffedbf,.45).fillRoundedRect(x,y,C-4,C-4,6);
              this.linePreviewArt.lineStyle(2,0xffdc7e,.95).strokeRoundedRect(x+1,y+1,C-6,C-6,6);
            }
          }
        }
      }
    }
    for(let i=this.tileCount;i<this.tiles.length;i++)this.tiles[i].setVisible(false);
    if(this.chestTimer===undefined)this.scheduleChestTick();
    this.wake();
  }

  update(time:number){
    // Animate just the overlay's alpha; never rebuild the board every frame.
    // The existing render loop sleeps as soon as dragging/effects finish.
    if(this.linePreviewActive&&!this.reduceMotion){
      this.linePreviewArt.setAlpha(.40+.60*(.5+.5*Math.cos(time*2*Math.PI/700)));
    }
  }
}
new Phaser.Game({type:Phaser.AUTO,parent:'game',width:W,height:H,transparent:true,scene:Puzzle,scale:{mode:Phaser.Scale.FIT,autoCenter:Phaser.Scale.CENTER_BOTH},render:{antialias:true},fps:{limit:navigator.maxTouchPoints>0?30:60},input:{activePointers:2},audio:{noAudio:true}});
