import { boot } from "./machine.mjs";
import { dis } from "./dis.mjs";
const m = boot(); let hist=[];
for (let i=0;i<80000000;i++){ const pc=m.pc; hist.push(pc); if(hist.length>40)hist.shift();
  m.keys[4] = (m.t>7e6 && m.t<9e6)?0xfe:0xff;
  m.step(); if (m.pc<0x6000 && m.t>7e6){ console.log("leave from",pc.toString(16),"->",m.pc.toString(16),"t",m.t,"sp",m.sp.toString(16)); console.log(hist.slice(-25).map(x=>x.toString(16)+" "+dis(m.mem,x).text).join("\n")); break;} }
console.log("end pc",m.pc.toString(16),"t",m.t,"iff",m.iff1)
