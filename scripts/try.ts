import Papa from "papaparse"; import fs from "fs"; import { runPipeline } from "../lib/pipeline";
const csv = fs.readFileSync("../src/data/messy-properties.csv","utf8");
const rows = Papa.parse<Record<string,string>>(csv,{header:true,skipEmptyLines:true}).data;
const { golden, summary } = runPipeline(rows, new Date("2026-12-23"));
console.log(JSON.stringify(summary,null,1));
const g = golden.find(g=>g.key.startsWith("2765 walnut"))!; console.log(JSON.stringify(g,null,1).slice(0,2500));
