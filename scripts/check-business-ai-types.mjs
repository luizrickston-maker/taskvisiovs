import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const current = process.cwd();
if(!process.argv[2]) {
 console.error('Usage: node scripts/check-business-ai-types.mjs <separate-baseline-checkout>');
 process.exit(2);
}
const baseline = path.resolve(process.argv[2]);
if(baseline.toLowerCase()===current.toLowerCase()) throw new Error('Baseline must be a separate checkout from before the feature.');
function diagnostics(root) {
 const file=ts.readConfigFile(path.join(root,'tsconfig.app.json'),ts.sys.readFile);
 const config=ts.parseJsonConfigFileContent(file.config,ts.sys,root);
 const program=ts.createProgram(config.fileNames,config.options);
 return ts.getPreEmitDiagnostics(program).map(d=>({file:d.file?path.relative(root,d.file.fileName).replaceAll('\\','/'):'config',code:d.code,message:ts.flattenDiagnosticMessageText(d.messageText,' ')}));
}
console.log('Checking baseline TypeScript diagnostics...');
const before=diagnostics(baseline);
console.log('Checking feature TypeScript diagnostics...');
const after=diagnostics(current);
const key=d=>`${d.file}:${d.code}:${d.message}`;
const old=new Set(before.map(key));
const introduced=after.filter(d=>!old.has(key(d)));
const report={baseline:before.length,current:after.length,introduced};
fs.writeFileSync('.specs/features/business-ai-autonomy/typecheck.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
process.exitCode=introduced.length?1:0;
