export function pcm16(samples,rate){
 const step=rate/16000,n=Math.floor(samples.length/step),out=new Int16Array(n)
 for(let i=0;i<n;i++){
  const start=Math.floor(i*step),end=Math.max(start+1,Math.floor((i+1)*step))
  let a=0;for(let j=start;j<end&&j<samples.length;j++)a+=samples[j]
  a=Math.max(-1,Math.min(1,a/Math.max(1,Math.min(end,samples.length)-start)))
  out[i]=a<0?a*32768:a*32767
 }
 return out
}
