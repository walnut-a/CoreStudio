export function componentSource(tsx: boolean) {
  return `import {useState} from "react";
import palette from "./palette.json";
${tsx ? "type Finish = { name: string; id: string; color: string; base: string };" : ""}
export default function Radio(){
  const [index,select]=useState(0);
  const item${tsx ? ": Finish" : ""}=palette[index];
  return <main style={{position:"fixed",inset:0,overflow:"auto",background:"#faf9f6",font:"15px system-ui",color:"#253b39",padding:"8%"}}>
    <small style={{letterSpacing:2}}>FORMA / MATERIAL STUDY</small>
    <h1 style={{fontSize:"clamp(28px,6vw,46px)",letterSpacing:"-.04em",margin:"10px 0 22px"}}>{item.name}</h1>
    <div style={{background:item.base,borderRadius:12}}>
      <img alt="收音机" style={{display:"block",width:"100%",borderRadius:12,filter:index===1?"hue-rotate(47deg)":"none"}} src="/radio.svg"/>
    </div>
    <div style={{display:"flex",justifyContent:"space-between",margin:"24px 0 16px"}}><b>机身配色</b><span>${
      tsx ? "TSX" : "JSX"
    } · {item.id}</span></div>
    <div style={{display:"flex",gap:10}}>
    {palette.map((p,i)=><button key={p.id} aria-pressed={i===index} onClick={()=>select(i)}
      style={{cursor:"pointer",color:i===index?"white":p.color,font:"inherit",background:i===index?p.color:"transparent",border:"1px solid "+p.color,borderRadius:24,padding:"8px 18px"}}>{p.name}</button>)}
    </div>
  </main>;
}`;
}
