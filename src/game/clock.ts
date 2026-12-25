/**
 * The server's clock as seen from this device, so every screen counts down together.
 * A state message says when it left the server but not how long it travelled; taken at face value, a phone on a slow
 * network shows more time than the host. Here each round trip is measured and half of it is allowed for. The shortest
 * round trips are the most exact, so the best recent one is used.
 */
const KEEP=12,MAX_AGE_MS=60_000;
interface Sample {offset:number;error:number;at:number}
export class ServerClock {
 private samples:Sample[]=[];
 private floor=-Infinity;
 constructor(private deviceNow:()=>number=()=>Date.now()) {}
 /** Milliseconds to add to this device's clock. */
 get offset():number {
  if(!this.samples.length)return Number.isFinite(this.floor)?this.floor:0;
  return this.samples.reduce((best,sample)=>sample.error<best.error?sample:best).offset;
 }
 now():number {return this.deviceNow()+this.offset;}
 /** A request sent at `sentAt` was answered with the server's time. */
 measured(serverTime:number,sentAt:number,receivedAt=this.deviceNow()):void {
  const error=(receivedAt-sentAt)/2;
  if(!Number.isFinite(serverTime)||!(error>=0))return;
  const sample={offset:serverTime-(sentAt+receivedAt)/2,error,at:receivedAt};
  // Two honest measurements always overlap. If they do not, this device's clock was changed: start again.
  if(this.samples.some(other=>Math.abs(other.offset-sample.offset)>other.error+sample.error+50))this.samples=[];
  this.samples=[...this.samples.filter(other=>receivedAt-other.at<MAX_AGE_MS),sample].slice(-KEEP);
 }
 /** A message that only says when it left. It was sent no later than now, so it gives the least the offset can be. */
 heard(serverTime:number):void {
  if(!Number.isFinite(serverTime))return;
  const least=serverTime-this.deviceNow();
  if(!this.samples.length){this.floor=Math.max(this.floor,least);return;}
  if(least>this.offset+50){this.samples=[];this.floor=least;}
 }
 /** Milliseconds until a countdown to `deadline` shows its next whole second. */
 untilNextSecond(deadline:number):number {
  const left=deadline-this.now();
  return left<=0?1000:(left%1000||1000)+2;
 }
}
