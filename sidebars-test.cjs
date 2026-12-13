// Synthetic notes, native Chromium pointer drags and keyboard resize.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const url = pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href;

async function suite() {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1600, height: 960 } });
    const errors = [];
    p.setDefaultTimeout(4200);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url);
    const notes = {
      "Main.md": "core text",
      "Side.md": "side text",
      "Lower.md": "lower text",
      "Other.md": "other text",
    };
    await p.evaluate((files) => {
      localStorage.clear();
      localStorage.setItem("slate:notes", JSON.stringify(files));
      localStorage.setItem("slate:id", JSON.stringify("Main.md"));
      localStorage.setItem(
        "slate:session:demo",
        JSON.stringify({ tabs: ["Main.md", "Side.md"] }),
      );
    }, notes);
    await p.reload();
    const file = (k) => p.locator('.tree .file[title="' + k + '"]');
 const sel=s=>p.locator(s)
 const left=sel('.left .side-content').first(),right=sel('.right .side-content').first(),main=sel('.note')
 const side=(k,c='')=>sel(c+' [data-side-key="'+k+'"]')
 const tab=k=>sel('.note .tabs [data-key="'+k+'"]')
 const pane=k=>sel('.dock-tab[data-key="'+k+'"]')
 async function move(src,target,x=.5,y=.5){
  await src.waitFor();await target.waitFor()
  await src.scrollIntoViewIfNeeded()
  const a=await src.boundingBox(),b=await target.boundingBox()
  await p.mouse.move(a.x+a.width*.42,a.y+a.height*.51);await p.mouse.down()
  await p.mouse.move(b.x+b.width*x,b.y+b.height*y,{steps:20})
  await p.mouse.move(b.x+b.width*x+1,b.y+b.height*y+1)
  await p.mouse.up()
 }
 await p.getByRole('button',{name:'Toggle right sidebar'}).first().click()
 await move(side(':Outline'),main)
 await tab(':Outline').waitFor()
 assert.equal(await side(':Outline').count(),0)
 await move(tab(':Outline'),left,.5,.95)
 await side(':Outline','.left').waitFor()
 assert.equal(await sel('.left .side-group').count(),2)
 assert.equal(await tab(':Outline').count(),0)
 await move(side(':Outline'),right)
 await side(':Outline','.right').waitFor()
 assert.equal(await sel('.left .side-group').count(),1)
 console.log('PASS right sidebar to main tab to lower left group and back')
 await move(side(':Files'),main,.07,.52)
 await pane(':Files').waitFor()
 await sel('.dock-body .explorer').waitFor()
 await move(pane(':Files'),right,.4,.92)
 await sel('.right .explorer').waitFor()
 assert.equal(await pane(':Files').count(),0)
 await move(side(':Files'),sel('.left .side-strip').first(),.1,.45)
 await sel('.left .explorer').waitFor()
 console.log('PASS left tools to a split, split to sidebar, opposite sidebar and header')
 await move(tab('Side.md'),left)
 await sel('.left .cm-content').getByText('side text').waitFor()
 await sel('.left .cm-content').first().click()
 await p.keyboard.press('Control+End');await p.keyboard.insertText(' edit')
 await move(side('Side.md'),main,.92,.5)
 await pane('Side.md').waitFor()
 await move(pane('Side.md'),right)
 await sel('.right .cm-content').getByText('side text edit').waitFor()
 await move(side('Side.md'),tab('Main.md'),.2,.45)
 await tab('Side.md').waitFor()
 assert.equal(await sel('.tabs .tab').first().getAttribute('data-key'),'Side.md')
 await sel('.note .cm-content').getByText('side text edit').waitFor()
 console.log('PASS main note to file sidebar without moving file, editing, undocking, returning between tabs')
 await move(side(':Search'),right)
 await sel('.right .query input').fill('core text')
 await sel('.right [title="Main.md"]').waitFor()
 await move(side(':Search'),main)
 await sel('.note .query input').waitFor()
 assert.equal(await sel('.note .query input').inputValue(),'core text')
 await move(tab(':Search'),left,.4,.92)
 await p.reload()
 await sel('.left .query input').waitFor()
 assert.equal(await sel('.left .side-group').count(),2)
 await move(side(':Search'),sel('main'),.996,.45)
 await side(':Search','.right').waitFor()
 console.log('PASS collapsed right sidebar accepts a drop')
 assert.deepEqual(errors,[])
 console.log('PASS live search, sidebar stack and layout restoration')
 }finally{await browser.close()}
}
suite().catch(e=>{console.error(e);process.exitCode=1})
