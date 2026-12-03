/** Conservative compatibility guard for the announced 2026-12-06 overseas I/O change.
 * This is NOT the new broker schema. Only previously verified field names are accepted for calculations.
 * Unknown/missing data is never interpreted as a zero balance or zero fill.
 */
export const AFFECTED_FOREIGN_PATHS=[
 "/gbstock/inquiry/v1/buyableAmount","/gbstock/inquiry/v1/unexecuted",
 "/gbstock/inquiry/v1/balance","/gbstock/inquiry/v1/reservedInquiry"
] as const;
export const REPLACED_PNL_PATHS:Readonly<Record<string,string>>=Object.freeze({
 "/krstock/inquiry/v1/dailyPnl":"commonInquiryPeriodPnl",
 "/gbstock/inquiry/v1/periodPnl":"commonInquiryPeriodPnl",
 "/gbstock/inquiry/v1/periodPnlDetail":"commonInquiryPeriodPnlDetail",
 "/krstock/inquiry/v1/tradingPnl":"commonInquiryTradingPnl"
});
export function replacementFor(path:string){return Object.hasOwn(REPLACED_PNL_PATHS,path)?REPLACED_PNL_PATHS[path]:undefined;}
export function decimalValue(v:unknown):number|null{
 if(typeof v!=="number"&&(typeof v!=="string"||!/^[-+]?\d+(?:\.\d+)?$/.test(v.trim())))return null;
 const n=Number(v);
 if(!Number.isFinite(n)||Math.abs(n)>Number.MAX_SAFE_INTEGER)return null;
 return n;
}
function object(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==="object"&&!Array.isArray(v);}
function rows(v:unknown):Record<string,unknown>[]{
 if(!Array.isArray(v)||!v.every(object))throw Error("NH_FOREIGN_SCHEMA_UNVERIFIED_ROWS");
 return v;
}
function requireNumeric(r:Record<string,unknown>,keys:string[],nonnegative=false){
 for(const k of keys){const v=decimalValue(r[k]);if(v===null||(nonnegative&&v<0))throw Error("NH_FOREIGN_SCHEMA_UNVERIFIED_FIELD_"+k);}
}
export function assertForeignResponse(path:string,data:unknown){
 if(path!=="/gbstock/inquiry/v1/balance"&&path!=="/gbstock/inquiry/v1/unexecuted")return;
 if(!object(data))throw Error("NH_FOREIGN_SCHEMA_UNVERIFIED_ENVELOPE");
 const code=String(data.rsp_cd??"");
 // Unrecognized business codes stay visible to the caller, which already rejects them for calculations.
 if(!["00166","13578","00218"].includes(code))return;
 const balance=path.endsWith("/balance"),key=balance?"Output_1":"Output_0";
 if(code==="13578"&&data[key]===undefined){
  // Only a genuine empty envelope; do not turn alternate non-empty blocks into zero positions.
  if(Object.entries(data).some(([k,v])=>k.startsWith("Output_")&&k!==key&&Array.isArray(v)&&v.length>0))
   throw Error("NH_FOREIGN_SCHEMA_UNVERIFIED_EMPTY");
  return;
 }
 if(Object.entries(data).some(([k,v])=>/^Output_\d+$/.test(k)&&k!==key&&Array.isArray(v)&&v.length>0))throw Error("NH_FOREIGN_SCHEMA_UNVERIFIED_EXTRA_ROWS");
 const list=rows(data[key]);
 if(code==="13578"&&list.length)throw Error("NH_FOREIGN_SCHEMA_NO_DATA_WITH_ROWS");
 const seen=new Set<string>();
 for(const r of list){
  if(balance){
   const symbol=typeof r.iem_cd==="string"?r.iem_cd.trim():"";
   if(!symbol)throw Error("NH_FOREIGN_SCHEMA_UNVERIFIED_SYMBOL");
   // Existing portfolio view is US-only, keyed by ticker; do not guess whether duplicate rows are additive.
   if(seen.has(symbol))throw Error("NH_FOREIGN_DUPLICATE_POSITION_REVIEW_REQUIRED");
   seen.add(symbol);
   requireNumeric(r,["cns_bse_bnc_qty"],true);
   requireNumeric(r,["krw_eal_amt","fc_eal_amt","krw_eal_pls_amt","fc_eal_pls_amt","eal_pft_rt1"]);
  }else{
   if(!String(r.tck_iem_cd??r.iem_cd??"").trim())throw Error("NH_FOREIGN_SCHEMA_UNVERIFIED_SYMBOL");
   requireNumeric(r,["orr_qty","cns_qty","can_qty","ny_cns_orr_qty"],true);
   if(decimalValue(r.cns_qty)!>0)requireNumeric(r,["cns_pr"],true);
  }
 }
}
