void({default: fetch, FormData: FeFoDa, File: FeFi} = require("node-fetch"))
void({JSDOM} = require("jsdom"))
void({promises: fs} = require("fs"))
rl = require("readline-sync")
exists = require("util").promisify(require("fs").exists)
run = require("util").promisify(require("child_process").execFile)
cfg = require("path").join(require("os").homedir(),".gradmna/webtiles.txt")

function constructFull(path) {return new URL(path,"https://webtiles.kicya.net").href}

async function fetchJSDOM() {
	var txt = await (await fetch.apply(this,arguments)).text()
	return new JSDOM(txt)
}

function parseBaked(from,what) {
	return JSON.parse([].filter.call(from.window.document.querySelectorAll("script[type=\"application/json\"]"),function({id}){return id===what})[0].text) // fym `text`
}

function normalizeForTile(path) {
	var p = require("path").normalize("/"+path.replaceAll(new RegExp("/+","g"),"/")).replace(new RegExp("^/"),"")
	return (p.length==0)?"/":p
}

function segregate(a,fn) {
	return a.reduce(function(acc,v) {
		acc[1-Boolean(fn.apply(this,[].slice.call(arguments,1)))].push(v)
		return acc
	},[[],[]])
}

async function lsTile(site,path) {
	path = normalizeForTile(path)
	return [].filter.call((await fetchJSDOM(constructFull("/dashboard?"+(new URLSearchParams({site,path}))),{headers:{Cookie:cookies+site}})).window.document.querySelectorAll("div#dashboard > div.file-list > div[data-name]"),function(ent){return ent.getAttribute("data-name")!==".."}).map(function(ent){return[ent.classList.contains("directory"),normalizeForTile("/"+ent.getAttribute("data-path"))]})
}

async function lsFS(site,path) {
	return (await fs.readdir(require("path").join(site,path),{withFileTypes:true})).map(function(ent) {return [ent.isDirectory(),require("path").relative(site,require("path").join(ent.parentPath,ent.name))]})
}

async function readTile(site,path) {
	var res = ((parseBaked(await fetchJSDOM(constructFull("/editor?"+(new URLSearchParams({site,path}))),{headers:{Cookie:cookies+site}}),"editor-data").content)||(""))
	return (res.indexOf("\ufffd")!=-1)?"[binary]":res
}

async function readFS(site,path,bin=false) {
	try {
		return await fs.readFile(require("path").join(site,path),{encoding:bin?null:"utf8"})
	} catch (_) {return (bin?Buffer.from:String)("")}
}

async function stat(a) {
	if (!(await exists(a))) return undefined
	return await fs.stat(a)
}

async function pickFrom(q,inside,more,C) {
	function liner(a,idx) {
		return [((idx+1)+"").padStart(pad,0),a+""].join(" -- ")+"\n"
	}
	var ins = Array.from(inside)
	var pad = ((ins.length+1)+"").length
	var initial = ins.map(liner).concat([liner(((new Error()).stack.split("\n").slice(2).join("\n").indexOf("pickFrom")!==-1)?"back":"exit",-1)]).join("")
	while (true) {
		var v = rl.questionInt(`\n${initial}\n${q}: `)
		do {
			if (isNaN(v)) break
			if (v<=0) {
				if (v==0) return
			}
			if (v>ins.length) break
			var cb = C
			if (more) cb = function(a,aa){return Promise.try(C,a).then(pickFrom.apply.bind(pickFrom,this))}
			await cb(v-1)
		} while (false)
	}
}

void(!async function() {
	if (!(await exists(cfg))) {
		await fs.mkdir(require("path").dirname(cfg), {recursive:true})
		await fs.writeFile(cfg,rl.question("please paste your \x1b[3m__Host-session\x1b[0m cookie's value here: ",{hideEchoBack:true,mask:""}))
		console.log("\nthanks! now onto the real app…")
	}
	cookies = `kicya_hint=1; __Host-session=${await fs.readFile(cfg)}; site=`
	siteless = cookies.slice(0,-7)
	var sites = parseBaked(await fetchJSDOM(constructFull("/"),{headers:{Cookie:siteless}}),"user-data").sites.map(function({domain}){return domain})
	if (sites.length==0) throw new Error("please link a site to this kicya account!")
	console.log("welcome to grad's webtiles slop!")
	await pickFrom("pick a site",sites,true,function(sIdx) {
		var name = sites[sIdx]
		return [
			"pick an action",
			["edit one off file","update from webtiles to local","update from local to webtiles"],
			false,
			async function(v) {
				switch (v) {
					case 0:
						var f = normalizeForTile(rl.question("\ntype in a path to a file on your webtile (or enter nothing to cancel): "))
						if (f==="") break
						var tmp = require("path").join("/tmp/",f)
						// further code is mostly snatched from `case 1` and `case 2`
						await fs.writeFile(tmp, await readTile(name,f))
						run(rl.question("enter the executable that will edit your file: "),[tmp],{stdio:"ignore"})
						console.log("")
						while (rl.question("type \x1b[3mdone\x1b[0m (case insensitive) when you are done modifying the temporary file: ").toLowerCase()!="done") continue
						var fd = new FeFoDa()
						fd.set("file", new FeFi([await readFS("/",tmp,true)],"",{type:"application/octet-stream"}))
						fd.set("path",f)
						await fetch(constructFull("/api/files/delete?"+(new URLSearchParams({domain:name}))),{method:"POST",headers:{Cookie:cookies+name,Referer:constructFull("/dashboard?"+(new URLSearchParams({site:name,path:f}))),"Content-Type":"application/json"},body:JSON.stringify({path:f})})
						await fetch(constructFull("/api/files/upload?"+(new URLSearchParams({domain:name}))),{method:"POST",headers:{Cookie:cookies+name,Referer:constructFull("/dashboard?"+(new URLSearchParams({site:name,path:f})))},body:fd})
						await fs.rm(tmp,{recursive:true,force:true})
						break
					case 1:
						await fs.rm(sites[sIdx],{recursive:true,force:true})
						await fs.mkdir(name, {recursive:true})
						var toRead = ["/"]
						while (toRead.length>0) { // remember kids, recursion isn't reliable because the stack is still ram that has a limit!
							var newR = []
							for (var p of toRead) {
								var [dirs,files] = segregate(await lsTile(name,p),function([dir]){return dir})
								await Promise.all(files.map(async function([,f]) {
									await fs.writeFile(require("path").join(name,f), await readTile(name,f))
								}))
								await Promise.all(dirs.map(async function([,d]) {
									await fs.mkdir(require("path").join(name,d), {recursive:true})
									newR.push(d)
								}))
							}
							toRead=newR
						}
						console.log(`\ndone! your site is in the folder named \x1b[3m${name}\x1b[0m.`)
						break
					case 2:
						var s = await stat(name)
						if (s==undefined) throw new Error("directory for website doesn't exist!")
						if (!(s.isDirectory())) throw new Error("website directory is invalid!")
						var toRead = ["/"]
						while (toRead.length>0) {
							var newR = []
							for (var P of toRead) {
								var local = (await lsFS(name,P)).map(JSON.stringify)
								var tile = (await lsTile(name,P)).map(JSON.stringify)
								var both = Array.from(new Set(local.concat(tile))).map(JSON.parse)
								await Promise.all(both.map(async function(ent) {
									var nuke = function() {
										return fetch(constructFull("/api/files/delete?"+(new URLSearchParams({domain:name}))),{method:"POST",headers:{Cookie:cookies+name,Referer:constructFull("/dashboard?"+(new URLSearchParams({site:name,path:p}))),"Content-Type":"application/json"},body:JSON.stringify({path:p})})
									}
									var [isDir,p] = ent
									var online = tile.indexOf(JSON.stringify(ent))!=-1
									var here = local.indexOf(JSON.stringify(ent))!=-1
									var needsUpload = ((!(online))&&(here))
									if ((here)&&(isDir)) newR.push(p)
									if (((online)&&(here))&&(!(isDir))) {
										var lTxt = await readFS(name,p)
										var tTxt = await readTile(name,p)
										if (tTxt!=lTxt) {
											await nuke()
											needsUpload = true
										}
									}
									if (needsUpload) {
										if (isDir) return await fetch(constructFull("/api/files/create-directory?"+(new URLSearchParams({domain:name}))),{method:"POST",headers:{Cookie:cookies+name,Referer:constructFull("/dashboard?"+(new URLSearchParams({site:name,path:p}))),"Content-Type":"application/json"},body:JSON.stringify({path:p})})
										var fd = new FeFoDa()
										fd.set("file", new FeFi([await readFS(name,p,true)],"",{type:"application/octet-stream"}))
										fd.set("path",p)
										await fetch(constructFull("/api/files/upload?"+(new URLSearchParams({domain:name}))),{method:"POST",headers:{Cookie:cookies+name,Referer:constructFull("/dashboard?"+(new URLSearchParams({site:name,path:p})))},body:fd})
										return
									}
									if ((online)&&(!(here))) await nuke()
								}))
							}
							toRead = newR
						}
						console.log(`\ndone! the contents of the folder named \x1b[3m${name}\x1b[0m got upload to your webtile.`)
						break
					default: break
				}
			}
		]
	})
	console.log("\ngoodbye!")
}())

