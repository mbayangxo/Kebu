// Operator-only sandbox probe. Never posts to KEBU's live order ledger.
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

export async function refundProbe(input, env=process.env, transport=fetch) {
  const {provider, payment, requestId, amount, currency, refundId} = input;
  const stripe = provider === 'stripe';
  const key = stripe ? env.STRIPE_SECRET_KEY : env.PAYSTACK_SECRET_KEY;
  const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value);
  if (env.KEBU_PAYMENT_MODE !== 'test' || env.VERCEL_ENV === 'production' ||
      (!stripe && provider !== 'paystack') || !/^sk_test_[a-zA-Z0-9]+$/.test(key ?? ''))
    throw Error('Requires explicit test mode and a sandbox secret');
  if (!validId(requestId) || !Number.isSafeInteger(amount) || amount < 1 ||
      typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
      typeof payment !== 'string' || !(stripe ? /^pi_[A-Za-z0-9]+$/ : /^[A-Za-z0-9._=-]{1,128}$/).test(payment) ||
      (refundId !== undefined && (typeof refundId !== 'string' ||
        !(stripe ? /^re_[A-Za-z0-9]+$/ : /^[1-9][0-9]*$/).test(refundId))))
    throw Error('Invalid refund details');
  const base = stripe ? 'https://api.stripe.com/v1/refunds' : 'https://api.paystack.co/refund';
  async function call(id) {
    const headers = {Authorization:'Bearer '+key};
    let body;
    if (!id) {
      if (stripe) {
        headers['Idempotency-Key']='kebu-refund-'+requestId;
        body = new URLSearchParams({payment_intent:payment,amount:String(amount),'metadata[kebu_request]':requestId});
      } else {
        headers['Content-Type']='application/json';
        body = JSON.stringify({transaction:payment,amount,currency,reference:requestId});
      }
    }
    const res = await transport(base+(id ? '/'+id : ''),{
      method:id?'GET':'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(15000)
    });
    if (!res.ok) throw Error('Provider HTTP '+res.status+'; reconcile before retry');
    const result=await res.json();
    const data=stripe ? result : result.status === true && result.data;
    if (!data || data.amount !== amount || data.currency?.toUpperCase() !== currency ||
      (stripe ? data.payment_intent !== payment || data.metadata?.kebu_request !== requestId ||
        typeof data.id !== 'string' || !/^re_[A-Za-z0-9]+$/.test(data.id)
      : data.transaction?.reference !== payment || data.reference !== requestId ||
        !Number.isSafeInteger(data.id) || data.id < 1) ||
      (id && String(data.id)!==id)) throw Error('Refund evidence mismatch');
    return data;
  }
  const id = refundId ?? String((await call()).id);
  let data;
  try { data=await call(id); }
  catch { throw Error('Unconfirmed; recheck existing refund ID '+id+' without posting again'); }
  const status=data.status;
  const state=status===(stripe?'succeeded':'processed')?'confirmed':
    ['failed','canceled','cancelled'].includes(status)?'failed':
    ['pending','processing','received'].includes(status)?'pending':'review';
  return {provider,requestId,refundId:id,amount,currency,state};
}

if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const [action,provider,payment,requestId,minor,currency,refundId]=process.argv.slice(2);
  if (!['create','check'].includes(action) || (action==='check') !== (refundId!==undefined))
    throw Error('Expected create provider payment requestId minor currency OR check with refundId appended');
  try {
    const result=await refundProbe({provider,payment,requestId,amount:Number(minor),currency,refundId});
    console.log(JSON.stringify(result));
    if(result.state!=='confirmed')process.exitCode=2;
  } catch(error) {console.error(error.message);process.exitCode=1;}
}
