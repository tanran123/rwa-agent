import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
const ROOT="/Users/tlliu/Desktop/代码项目/rwa-agent";
const OUT=path.join(ROOT,"output","screenshots","P0-after");
fs.mkdirSync(OUT,{recursive:true});
const BASE="http://127.0.0.1:5173";
const user={id:"1",username:"admin",name:"管理员",roleId:"1",roleName:"超级管理员",orgs:[],menus:["*"]};
const browser=await chromium.launch({executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:true});
const context=await browser.newContext({viewport:{width:1600,height:1000},deviceScaleFactor:1});
await context.addInitScript((p)=>{try{localStorage.setItem("rwa-auth-v1",JSON.stringify({user:p,at:Date.now()}));}catch{}},user);
const page=await context.newPage();
const pages=[["06-产品配置工作台-产品组信息","/product-workbench/LOAN/info?entry=0&jurisdiction=HK&version=HK-SA-2026.1"],["07-产品配置工作台-标准字段与映射","/product-workbench/LOAN/fields?entry=0&jurisdiction=HK&version=HK-SA-2026.1"],["08-产品配置工作台-规则预览","/product-workbench/LOAN/rules?entry=0&jurisdiction=HK&version=HK-SA-2026.1"],["02-监管规则维护工作台","/versions/rv-hk-2026-1/workbench"],["01-版本列表","/versions"]];
for(const [name,url] of pages){await page.goto(BASE+url,{waitUntil:"domcontentloaded",timeout:60000});await page.waitForTimeout(2500);const file=path.join(OUT,name+".png");await page.screenshot({path:file,fullPage:true});console.log("OK",name,file);}
await browser.close();
