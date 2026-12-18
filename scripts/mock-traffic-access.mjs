// Only passed with Node --import by the isolated gateway integration test.
// It is not loaded, consulted, or supported by the deployed gateway.
import {registerHooks} from "node:module";
const wanted=new URL("../access.mjs",import.meta.url).href;
registerHooks({load(url, context, next) {
  if(url!==wanted) return next(url,context);
  return {format:"module",shortCircuit:true,source:`
    export function createAccessCheck(){
      return async token=>token==="test-owner-token" ? {expires:Date.now()+120000} : false;
    }
  `};
}});
