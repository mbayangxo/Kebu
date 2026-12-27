import test from 'node:test';
import assert from 'node:assert/strict';
import {rankNiches,authorizeCost,publicationGate,digest} from './core.mjs';
test('insufficient evidence cannot rank',()=>assert.equal(rankNiches([{name:'test',samples:[]}])[0].score,null));
test('duplicate evidence cannot rank',()=>{const s={videoId:'a',channelId:'b',source:'https://example.com',views:100,ageDays:2};assert.equal(rankNiches([{name:'test',samples:Array(10).fill(s)}])[0].score,null);});
test('paid and unknown costs blocked',()=>{for(const n of [1,-1,NaN,undefined,'0'])assert.throws(()=>authorizeCost(n));assert.doesNotThrow(()=>authorizeCost(0));});
test('approval binds reviewed manifest',()=>{const m={videoSha256:'abc',channelId:'channel',title:'title',description:'description',sources:['source'],review:Object.fromEntries(['facts','originality','rights','audio','visuals','metadata','disclosure'].map(k=>[k,true]))};const a={ownerApproved:true,manifestHash:digest(m)};assert.equal(publicationGate(m,a),true);assert.throws(()=>publicationGate({...m,title:'changed'},a));assert.throws(()=>publicationGate(m,{}));});
