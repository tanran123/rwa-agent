import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
const ROOT = "/Users/tlliu/Desktop/代码项目/rwa-agent";
const OUT = path.join(ROOT, "output", "screenshots", "监管规则配置管理");
const BASE = "http://127.0.0.1:5173";
const user = { id:"1", username:"admin", name:"管理员", roleId:"1", roleName:"超级管理员", orgs:[], menus:["*"] };
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
const context = await browser.newContext({ viewport:{width:1600,height:1000}, deviceScaleFactor:1 });
await context.addInitScript((payload)=>{ try{ localStorage.setItem("rwa-auth-v1", JSON.stringify({user:payload,at:Date.now()})); }catch{} }, user);
const page = await context.newPage();
const pages=[["28-产品标准字段管理","/fields"],["29-字段映射","/mappings"],["30-新建监管规则版本","/versions/new/workbench"]];
for(const [name,url] of pages){
  await page.goto(BASE+url,{waitUntil:"domcontentloaded",timeout:60000});
  await page.waitForTimeout(2200);
  const file=path.join(OUT,name+".png");
  await page.screenshot({path:file,fullPage:true});
  console.log("OK",name,file);
}
await browser.close();
