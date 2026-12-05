// Exact decimal arithmetic: no intermediate currency rounding or dynamic code evaluation.
const abs = n => n < 0n ? -n : n;
const gcd = (a, b) => b ? gcd(b, a % b) : abs(a);
export class Decimal {
  constructor(n, d = 1n) {
    if (!d) throw new Error('Cannot divide by zero');
    if (d < 0n) { n = -n; d = -d; }
    const g = gcd(n, d); this.n = n / g; this.d = d / g;
  }
  static from(value) {
    if (value instanceof Decimal) return value;
    const s = String(value ?? '').trim();
    if (!/^-?\d{1,15}(?:\.\d{1,12})?$/.test(s)) throw new Error('Enter a valid amount');
    const [whole, fraction = ''] = s.split('.');
    return new Decimal(BigInt(whole + fraction), 10n ** BigInt(fraction.length));
  }
  add(v) { v = Decimal.from(v); return new Decimal(this.n*v.d+v.n*this.d, this.d*v.d); }
  sub(v) { v = Decimal.from(v); return new Decimal(this.n*v.d-v.n*this.d, this.d*v.d); }
  mul(v) { v = Decimal.from(v); return new Decimal(this.n*v.n, this.d*v.d); }
  div(v) { v = Decimal.from(v); return new Decimal(this.n*v.d, this.d*v.n); }
  equals(v) { v = Decimal.from(v); return this.n === v.n && this.d === v.d; }
  round(digits = 2) {
    if (!Number.isInteger(digits) || digits < -6 || digits > 8) throw new Error('Invalid rounding');
    const scale = 10n ** BigInt(Math.abs(digits));
    const n = abs(this.n) * (digits >= 0 ? scale : 1n);
    const d = this.d * (digits < 0 ? scale : 1n);
    const rounded = (n / d + (n % d * 2n >= d ? 1n : 0n)) * (this.n < 0n ? -1n : 1n);
    return digits >= 0 ? new Decimal(rounded, scale) : new Decimal(rounded * scale);
  }
  fixed(digits = 2) {
    const r = this.round(digits), scale = 10n ** BigInt(digits);
    const scaled = abs(r.n) * scale / r.d, s = scaled.toString().padStart(digits + 1, '0');
    return (r.n < 0n ? '-' : '') + (digits ? s.slice(0, -digits) + '.' + s.slice(-digits) : s);
  }
}

const cellPattern = /^(\$?)([A-Z]{1,2})(\$?)([1-9]\d{0,2})$/;
function coords(ref) {
  const parts = cellPattern.exec(ref);
  if (!parts) throw new Error('Invalid cell reference');
  const column = [...parts[2]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  return { column, row: Number(parts[4]), fixedColumn: parts[1], fixedRow: parts[3] };
}
function letters(column) {
  return column <= 26 ? String.fromCharCode(64 + column) :
    letters(Math.floor((column - 1) / 26)) + letters((column - 1) % 26 + 1);
}
export function translateFormula(formula, from, to) {
  const a = coords(from), b = coords(to);
  return formula.replace(/\$?[A-Z]{1,2}\$?[1-9]\d{0,2}/gi, ref => {
    const c = coords(ref.toUpperCase());
    const row = c.row + (c.fixedRow ? 0 : b.row - a.row);
    const col = c.column + (c.fixedColumn ? 0 : b.column - a.column);
    if (row < 1 || row > 999 || col < 1 || col > 702) throw new Error('Copied reference is outside the sheet');
    return c.fixedColumn + letters(col) + c.fixedRow + row;
  });
}

const functions = {
  SUM:[1,128], AVERAGE:[1,128], MIN:[1,128], MAX:[1,128], COUNT:[1,128],
  ROUND:[2,2], ROUNDUP:[2,2], ROUNDDOWN:[2,2], ABS:[1,1], IF:[3,3]
};
const aggregates = new Set(['SUM','AVERAGE','MIN','MAX','COUNT']);
const cache = new Map();
export function parseFormula(formula) {
  if (cache.has(formula)) return cache.get(formula);
  if (typeof formula !== 'string' || !formula.startsWith('=') || formula.length > 512) throw new Error('Start the formula with = (up to 512 characters)');
  const source = formula.slice(1).toUpperCase();
  const tokens = source.match(/\s+|\$?[A-Z]{1,2}\$?[1-9]\d{0,2}|[A-Z]+|(?:\d+(?:\.\d*)?|\.\d+)|<>|<=|>=|[<>=()%+*/^,:-]/g) || [];
  if (tokens.join('') !== source) throw new Error('Unsupported symbol in formula');
  const t = tokens.filter(x => x.trim()), refs = new Set(), ranges = [];
  let i = 0, depth = 0;
  const take = x => { if (t[i] !== x) throw new Error('Expected ' + x); i++; };
  function atom() {
    if (++depth > 40) throw new Error('Formula is nested too deeply');
    const s = t[i++]; let n;
    if (s === '(') { n = expression(); take(')'); }
    else if (s === '+' || s === '-') n = { op:s === '-' ? 'neg' : 'pos', args:[atom()] };
    else if (cellPattern.test(s || '')) {
      const ref = s.replaceAll('$','');
      if (t[i] === ':') {
        i++; const end = t[i++];
        if (!cellPattern.test(end || '')) throw new Error('Enter the last cell of the range');
        const a = coords(ref), b = coords(end), list = [];
        if ((Math.abs(a.column-b.column)+1)*(Math.abs(a.row-b.row)+1)>2500) throw new Error('Range is too large');
        for (let r=Math.min(a.row,b.row); r<=Math.max(a.row,b.row); r++)
          for (let c=Math.min(a.column,b.column); c<=Math.max(a.column,b.column); c++) list.push(letters(c)+r);
        ranges.push(list); n = { range:list };
      } else { refs.add(ref); n = { ref }; }
    } else if (/^[A-Z]+$/.test(s || '')) {
      if (!Object.hasOwn(functions,s)) throw new Error('Unsupported function ' + s);
      take('('); const args = [expression()];
      while (t[i] === ',') { i++; args.push(expression()); }
      take(')');
      if (args.length < functions[s][0] || args.length > functions[s][1]) throw new Error('Check arguments for ' + s);
      if (!aggregates.has(s) && args.some(a=>a.range)) throw new Error('Use ranges inside SUM, AVERAGE, MIN, MAX or COUNT');
      n = { op:s, args };
    } else if (s && /^(?:\d|\.)/.test(s)) n = { value:Decimal.from(s.replace(/^\./,'0.').replace(/\.$/,'')) };
    else throw new Error('Expected a number, cell or function');
    depth--; return n;
  }
  function unary() {
    let n = atom();
    while (t[i] === '%') { i++; n = { op:'%', args:[n] }; }
    return n;
  }
  function chain(read, ops) {
    let n = read();
    while (ops.includes(t[i])) {
      const op=t[i++], right=read();
      if (n.range || right.range) throw new Error('Use ranges inside an aggregate function');
      n = { op, args:[n,right] };
    }
    return n;
  }
  const power = () => chain(unary,['^']);
  const product = () => chain(power,['*','/']);
  const sum = () => chain(product,['+','-']);
  function expression() { return chain(sum,['=','<>','<','>','<=','>=']); }
  const tree = expression();
  if (i !== t.length || tree.range) throw new Error('Invalid formula or range');
  const parsed = { tree, refs, ranges };
  if(cache.size >= 1500) cache.clear();
  cache.set(formula,parsed); return parsed;
}
function applyFunction(op, values) {
  const [a,b] = values, zero = Decimal.from('0');
  if (aggregates.has(op)) {
    if (op === 'COUNT') return Decimal.from(values.length);
    if (op === 'SUM' || op === 'AVERAGE') {
      const total = values.reduce((v,x)=>v.add(x),zero);
      return op === 'SUM' ? total : total.div(values.length);
    }
    return values.length ? values.reduce((v,x)=>(op==='MIN' ? v.sub(x).n>0n : v.sub(x).n<0n) ? x : v) : zero;
  }
  switch (op) {
    case 'ABS': return new Decimal(abs(a.n),a.d);
    case 'pos': return a;
    case 'neg': return new Decimal(-a.n,a.d);
    case '%': return a.div('100');
    case '+': return a.add(b);
    case '-': return a.sub(b);
    case '*': return a.mul(b);
    case '/': return a.div(b);
    case '^': {
      if (b.d!==1n || abs(b.n)>32n) throw new Error('Use a whole-number exponent from −32 to 32');
      const p=abs(b.n);
      return b.n<0n ? new Decimal(a.d**p,a.n**p) : new Decimal(a.n**p,a.d**p);
    }
    case 'ROUND': case 'ROUNDUP': case 'ROUNDDOWN': {
      if (b.d!==1n || b.n < -6n || b.n > 8n) throw new Error('Rounding digits must be between −6 and 8');
      if (op === 'ROUND') return a.round(Number(b.n));
      const scale = 10n ** abs(b.n);
      const n=abs(a.n)*(b.n>=0n ? scale : 1n), d=a.d*(b.n<0n ? scale : 1n);
      const result=(n/d + (op==='ROUNDUP' && n%d ? 1n : 0n)) * (a.n<0n ? -1n : 1n);
      return b.n>=0n ? new Decimal(result,scale) : new Decimal(result*scale);
    }
    default: {
      const diff=a.sub(b).n;
      const match={'=':diff===0n,'<>':diff!==0n,'<':diff<0n,'>':diff>0n,'<=':diff<=0n,'>=':diff>=0n};
      return Decimal.from(match[op]?'1':'0');
    }
  }
}
export function evaluateFormula(formula, resolve, exists = () => true) {
  function evaluate(n) {
    if (n.value) return n.value;
    if (n.ref) return resolve(n.ref);
    if (n.range) throw new Error('Use a range inside an aggregate function');
    if (n.op==='IF') return evaluate(n.args[evaluate(n.args[0]).n!==0n ? 1 : 2]);
    const values=[];
    for (const arg of n.args) {
      if (arg.range) { for(const ref of arg.range) if(exists(ref)) values.push(resolve(ref)); }
      else values.push(evaluate(arg));
    }
    const result=applyFunction(n.op,values);
    if (result.n.toString().length>256 || result.d.toString().length>256) throw new Error('Result exceeds sheet precision');
    return result;
  }
  return evaluate(parseFormula(formula).tree);
}
