// Inputs are decimal millimetres/degrees on a 10^-6 lattice. All proof
// comparisons use integers; displayed decimals are not used in decisions.
export const U=1000000n
const S=10n**27n,PI=3141592653589793238462643383n // floor(pi * S)
const max=(a,b)=>a>b?a:b,min=(a,b)=>a<b?a:b,abs=x=>x<0n?-x:x
const ceil=(a,b)=>(a+b-1n)/b
const num=x=>Number(x)/1e6
function sqrtFloor(n){
  if(n<2n)return n
  let x=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  while(true){const y=(x+n/x)/2n;if(y>=x)return x;x=y}
}
function lowerRoot(n){return sqrtFloor(n/S)}
function upperRoot(n){const k=lowerRoot(n);return k*k*S===n?k:k+1n}
export function units(v,name){
  if(!Number.isFinite(v)||Math.abs(v)>1e6||Number(Math.round(v*1e6))/1e6!==v)
    throw Object.assign(Error('输入必须为有限十进制数，最多六位小数'),{code:'PRECISION',detail:{name,v}})
  return BigInt(Math.round(v*1e6))
}
// Outward cosine enclosure on [0,pi/2]. Nonnegative absolute Taylor
// terms are bounded separately. Alternating remainder after order 40
// lies between minus the next term and zero.
export function cosBounds(angle){
  let a=abs(angle)%(360n*U)
  if(a>180n*U)a=360n*U-a
  const negative=a>90n*U
  if(negative)a=180n*U-a
  if(a===90n*U)return [0n,0n]
  const x=a*PI/(180n*U),y=ceil(a*(PI+1n),180n*U)
  let t=S,v=S,lo=S,hi=S
  for(let k=1n;k<=21n;k++){
    const denominator=S*S*(2n*k-1n)*(2n*k)
    t=t*x*x/denominator;v=ceil(v*y*y,denominator)
    if(k===21n){lo-=v;break}
    if(k%2n){lo-=v;hi-=t}else{lo+=t;hi+=v}
  }
  lo=max(lo,0n);hi=min(hi,S)
  return negative?[-hi,-lo]:[lo,hi]
}
function squared(g,a,[l,h]){
  const sum=(g*g+a*a)*S
  return [sum-2n*g*a*h,sum-2n*g*a*l]
}
export function boundClosure({nominal:n,errors:e,start,end,phi}){
  const halfTurn=180n*U,extra=e.mountDeg+e.zeroDeg
  const low=start-phi-extra,high=end-phi+extra
  const critical=new Set([low,high])
  for(let k=low/halfTurn-1n;k<=high/halfTurn+1n;k++){
    const angle=k*halfTurn
    if(angle>=low&&angle<=high)critical.add(angle)
  }
  const angles=[...critical].sort((a,b)=>a<b?-1:1)
  const cosines=angles.map(cosBounds)
  const cMax=cosines.map(x=>x[1]).reduce(max),cMin=cosines.map(x=>x[0]).reduce(min)
  const [g0,g1]=[n.AD-e.AD,n.AD+e.AD],[a0,a1]=[n.AB-e.AB,n.AB+e.AB]
  const [b0,b1]=[n.BC-e.BC,n.BC+e.BC],[c0,c1]=[n.CD-e.CD,n.CD+e.CD]
  const sum=b0+c0,inner=max(abs(b1-c0),abs(b0-c1))
  const diff=max(0n,max(g0-a1,a0-g1))
  // d² = (g-a)² + 2ga(1-cos). Independent minima give a lower
  // enclosure, not necessarily an attainable configuration.
  const d2lo=diff*diff*S+2n*g0*a0*(S-cMax)
  const corners=[g0,g1].flatMap(g=>[a0,a1].map(a=>[g,a]))
  const d2hi=corners.map(([g,a])=>squared(g,a,[cMin,cMin])[1]).reduce(max)
  const d0=lowerRoot(d2lo),d1=upperRoot(d2hi)
  const ok=d0>inner&&d1<sum
  const height=ok?sqrtFloor((sum*sum-d1*d1)*(d0*d0-inner*inner))/(2n*d1):0n
  let witness=null
  // A concrete witness must satisfy the reverse inequality using the
  // opposite rounding direction. A loose bound alone is never a failure.
  if(!ok)outer:for(const [i,t] of angles.entries()){
    const command=min(end,max(start,t+phi)),shift=t+phi-command
    const zero=min(e.zeroDeg,max(-e.zeroDeg,shift)),mount=zero-shift
    for(const [g,a] of [...corners,[n.AD,n.AB],...(diff===0n?[[max(g0,a0),max(g0,a0)]]:[])]){
      const [l,h]=squared(g,a,cosines[i])
      for(const [b,c] of [[b0,c0],[b1,c0],[b0,c1]]){
        const upper=(b+c)**2n*S,lower=(b-c)**2n*S
        if(l>upper||h<lower||(l===h&&(l===upper||h===lower))){
          const reason=l>upper||h<lower?'unreachable':'singular'
          witness={reason,commandDeg:num(command),mountDeg:num(mount),zeroDeg:num(zero),relativeDeg:num(t),
            lengths:{AD:num(g),AB:num(a),BC:num(b),CD:num(c)},distanceBounds:[num(lowerRoot(l)),num(upperRoot(h))],
            admissibleOpenInterval:[num(abs(b-c)),num(b+c)]}
          break outer
        }
      }
    }
  }
  return {status:ok?'proved':witness?'counterexample':'unresolved',
    relativeRangeDeg:[num(low),num(high)],criticalDeg:angles.map(num),
    distanceBounds:[num(d0),num(d1)],requiredOpenInterval:[num(inner),num(sum)],
    margins:{inner:num(d0-inner),outer:num(sum-d1)},branchAltitudeLower:ok?num(height):null,
    signedBranchSeparationLower:ok?num(2n*height):null,witness}
}
