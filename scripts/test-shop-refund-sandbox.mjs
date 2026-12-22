import test from 'node:test';
import assert from 'node:assert/strict';
import {refundProbe} from './shop-refund-sandbox.mjs';

const env={STRIPE_SECRET_KEY:'sk_test_fixture',PAYSTACK_SECRET_KEY:'sk_test_fixture',KEBU_PAYMENT_MODE:'test'};
const input={provider:'stripe',payment:'pi_fixture',requestId:'request_01',amount:125,currency:'USD'};
const receipt={id:'re_fixture',payment_intent:input.payment,amount:125,currency:'usd',metadata:{kebu_request:input.requestId},status:'succeeded'};
test('refuses live or ambiguous environments and fractional subunits without network',async()=>{
  let calls=0;
  for(const patch of [{STRIPE_SECRET_KEY:'sk_live_fixture'},{VERCEL_ENV:'production'},{KEBU_PAYMENT_MODE:''}])
    await assert.rejects(refundProbe(input,{...env,...patch},()=>calls++));
  await assert.rejects(refundProbe({...input,amount:1.5},env,()=>calls++));
  assert.equal(calls,0);
});
test('Stripe requires fresh provider confirmation and uses stable idempotency key',async()=>{
  const methods=[];
  const r=await refundProbe(input,env,async(url,req)=>{
    methods.push(req.method);
    if(req.method==='POST'){
      assert.equal(req.headers['Idempotency-Key'],'kebu-refund-request_01');
      assert.equal(req.body.get('amount'),'125');
      return Response.json(receipt);
    }
    assert.ok(url.endsWith('/re_fixture'));
    return Response.json({...receipt,status:'pending'});
  });
  assert.deepEqual(methods,['POST','GET']);
  assert.equal(r.state,'pending');
});
test('checking existing refund never creates another, and fails closed on mismatches',async()=>{
  const existing={...input,refundId:'re_fixture'};
  for(const patch of [{id:'re_wrong'},{currency:'ngn'},{amount:126},{payment_intent:'pi_wrong'},{metadata:{}}])
    await assert.rejects(refundProbe(existing,env,async()=>Response.json({...receipt,...patch})));
  const r=await refundProbe(existing,env,async(_,req)=>{
    assert.equal(req.method,'GET');return Response.json(receipt);
  });
  assert.equal(r.state,'confirmed');
});
test('Paystack distinguishes API acceptance from processed, failed and unresolved refunds',async()=>{
  for(const [status,state] of [['processed','confirmed'],['failed','failed'],['needs-attention','review']]){
    const r=await refundProbe({...input,provider:'paystack',payment:'order123'},env,async(url,req)=>{
      if(req.method==='POST') assert.equal(JSON.parse(req.body).reference,input.requestId);
      else assert.ok(url.endsWith('/refund/17'));
      return Response.json({status:true,data:{id:17,amount:125,currency:'USD',transaction:{reference:'order123'},reference:input.requestId,status}});
    });
    assert.equal(r.state,state);
  }
});
