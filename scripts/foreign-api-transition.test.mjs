import test from "node:test";
import assert from "node:assert/strict";
import {assertForeignResponse,decimalValue,replacementFor,AFFECTED_FOREIGN_PATHS} from "../dist/foreign-response-guard.js";
import {loadOperations,findOperation} from "../dist/spec.js";
import {callRest} from "../dist/client.js";
import {summarizeBalances,normalizeOrders} from "../dist/portfolio.js";
import {analyzeRecentUsFills} from "../dist/recent-buys.js";
const balance="/gbstock/inquiry/v1/balance",orders="/gbstock/inquiry/v1/unexecuted";
const position={iem_cd:"TEST",iem_nm:"Synthetic",cns_bse_bnc_qty:"0.125",krw_eal_amt:1500,fc_eal_amt:"1.25",krw_eal_pls_amt:300,fc_eal_pls_amt:0.25,eal_pft_rt1:25};
const order={iem_cd:"TEST",orr_no:1,orr_dt:"20261206",sby_dit_nm:"매수",orr_qty:"0.125",cns_qty:0.125,can_qty:0,ny_cns_orr_qty:0,cns_pr:8,fc_orr_uit_pr:8};
const envelope=(p)=>({rsp_cd:"00166",Output_0:{},Output_1:[p]});
test("fractional shares and fills remain decimal, not rounded or discarded",()=>{
 const d=envelope(position);assert.doesNotThrow(()=>assertForeignResponse(balance,d));
 const normalized=summarizeBalances({Output_1:[]},d).positions[0];assert.equal(normalized.quantity,0.125);
 const o={rsp_cd:"00166",Output_0:[order]};assert.doesNotThrow(()=>assertForeignResponse(orders,o));
 const filled=normalizeOrders(o);assert.equal(filled[0].filled_quantity,0.125);assert.equal(filled[0].status,"filled");
 const r=analyzeRecentUsFills(filled,[{symbol:"TEST",name:"Synthetic",quantity:0.125,market_value_usd:1.25,market_value_krw:1500,valuation_fx_krw_per_usd:1200}],["20261206"],true);
 assert.equal(r.ok,true);assert.equal(r.filled_recent_buys[0].indicative_purchase_to_valuation_change_usd,0.25);
});
test("unexpected blocks, duplicates and missing quantities fail instead of inventing totals",()=>{
 assert.throws(()=>assertForeignResponse(balance,{rsp_cd:"00166",Output_0:{}}),/ROWS/);
 assert.throws(()=>assertForeignResponse(balance,{...envelope(position),Output_1:[position,{...position,cns_bse_bnc_qty:2}]}),/DUPLICATE/);
 assert.throws(()=>assertForeignResponse(balance,{...envelope(position),Output_2:[position]}),/EXTRA_ROWS/);
 for(const q of [undefined,null,"",true,"invalid",-1,Infinity])assert.throws(()=>assertForeignResponse(balance,envelope({...position,cns_bse_bnc_qty:q})),/FIELD/);
 assert.throws(()=>assertForeignResponse(orders,{rsp_cd:"00166",Output_0:[{...order,cns_qty:undefined}]}),/FIELD/);
 assert.doesNotThrow(()=>assertForeignResponse(orders,{rsp_cd:"13578",Output_0:[]}));
 assert.doesNotThrow(()=>assertForeignResponse(orders,{rsp_cd:"13578"}));
 assert.throws(()=>assertForeignResponse(balance,{rsp_cd:"13578",Output_2:[position]}),/EMPTY/);
 assert.equal(decimalValue("0.000001"),0.000001);
});
test("locally superseded PnL routes are not discoverable or callable",async()=>{
 for(const [id,path,replacement] of [
  ["krstockInquiryDailyPnl","/krstock/inquiry/v1/dailyPnl","commonInquiryPeriodPnl"],
  ["gbstockInquiryPeriodPnl","/gbstock/inquiry/v1/periodPnl","commonInquiryPeriodPnl"],
  ["gbstockInquiryPeriodPnlDetail","/gbstock/inquiry/v1/periodPnlDetail","commonInquiryPeriodPnlDetail"],
  ["krstockInquiryTradingPnl","/krstock/inquiry/v1/tradingPnl","commonInquiryTradingPnl"]
 ]){
  assert.equal(findOperation(id),undefined);assert.equal(replacementFor(path),replacement);
  assert.ok(findOperation(replacement));await assert.rejects(callRest({},path,{}),/LOCAL_LEGACY_API_DISABLED/);
 }
 assert.ok(AFFECTED_FOREIGN_PATHS.every(p=>loadOperations().some(o=>o.path===p)));
});
test("decimal sum floating point residue does not reject 0.1 plus 0.2 held as 0.3",()=>{
 const base=normalizeOrders({Output_0:[order]})[0];
 const r=analyzeRecentUsFills([{...base,filled_quantity:0.1},{...base,order_no:2,filled_quantity:0.2}],[{symbol:"TEST",name:"Synthetic",quantity:0.3,market_value_usd:3,market_value_krw:3600,valuation_fx_krw_per_usd:1200}],["20261206"],true);
 assert.equal(r.ok,true);assert.equal(r.filled_recent_buys[0].estimate_quality,"INDICATIVE_NOT_LOT_VERIFIED");
});
