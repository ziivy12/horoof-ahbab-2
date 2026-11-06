import {useEffect, useRef} from 'react';

/** Quiet procedural music. Audio starts only after a user gesture and stops on mute/unmount. */
export default function useMusic(enabled:boolean, playing=true) {
 const contextRef=useRef<AudioContext|null>(null);
 useEffect(()=>{
  if(!enabled||!playing)return;
  let disposed=false,interval:ReturnType<typeof setInterval>|undefined,step=0;
  const notes=[261.63,329.63,392,493.88,392,329.63,293.66,392,440,523.25,440,392];
  const tick=()=>{
   const context=contextRef.current;
   if(disposed||!context||context.state!=='running'||document.hidden)return;
   const time=context.currentTime,frequency=notes[step++%notes.length];
   for(const [multiple,volume] of [[1,.009],[.5,.004]]) {
    const oscillator=context.createOscillator(),gain=context.createGain();
    oscillator.type='sine';oscillator.frequency.value=frequency*multiple;
    gain.gain.setValueAtTime(.0001,time);
    gain.gain.exponentialRampToValueAtTime(volume,time+.07);
    gain.gain.exponentialRampToValueAtTime(.0001,time+1.6);
    oscillator.connect(gain);gain.connect(context.destination);
    oscillator.start(time);oscillator.stop(time+1.65);
    oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
   }
  };
  const start=()=>{
   if(disposed)return;
   try {
    const context=contextRef.current??new AudioContext();contextRef.current=context;
    void context.resume().then(()=>{
     if(disposed||context.state!=='running'||interval)return;
     tick();interval=setInterval(tick,820);
    }).catch(()=>{});
   }catch{/* Audio is optional on browsers without Web Audio. */}
  };
  document.addEventListener('pointerdown',start);
  document.addEventListener('keydown',start);
  // A prior click can grant autoplay permission; otherwise wait for the next gesture.
  if(navigator.userActivation?.hasBeenActive)start();
  return ()=>{
   disposed=true;if(interval)clearInterval(interval);
   document.removeEventListener('pointerdown',start);document.removeEventListener('keydown',start);
   const context=contextRef.current;contextRef.current=null;
   if(context&&context.state!=='closed')void context.close().catch(()=>{});
  };
 },[enabled,playing]);
}
