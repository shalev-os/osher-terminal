import assert from "node:assert/strict";
import {generateKeyPair,SignJWT,jwtVerify} from "jose";
import {createAccessCheck} from "./access.mjs";
const good=await generateKeyPair("RS256"), wrong=await generateKeyPair("RS256");
const config={team:"demo-account",audience:"a".repeat(64),email:"owner@example.com",
  verify:(token,opts)=>jwtVerify(token,good.publicKey,opts)};
const issuer="https://demo-account.cloudflareaccess.com",check=createAccessCheck(config);
const sign=({email=config.email,aud=config.audience,iss=issuer,exp="2m",sub="owner-id",type="app",key=good.privateKey}={})=>
  new SignJWT({email,type}).setProtectedHeader({alg:"RS256"}).setSubject(sub)
   .setIssuer(iss).setAudience(aud).setExpirationTime(exp).sign(key);
assert.ok(await check(await sign()));
for(const bad of [undefined,"abc",await sign({email:"guest@example.com"}),await sign({aud:"b".repeat(64)}),await sign({iss:"https://other.cloudflareaccess.com"}),await sign({exp:"0s"}),await sign({key:wrong.privateKey}),await sign({type:"org"}),await sign({sub:""})]) assert.equal(await check(bad),false);
assert.throws(()=>createAccessCheck({...config,audience:""}));
console.log("Valid owner assertion accepted; missing, forged, expired, wrong owner/audience/issuer and service assertions denied.");
