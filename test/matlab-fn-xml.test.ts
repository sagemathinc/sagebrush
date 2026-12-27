import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// lib/_matlab_fn/files_xml.py and _xml_xpath.py: matlab.io.xml's documents, parser, writer and XPath.  The values wanted
// are the class pages' rules, DOM Level 3 Core's and XPath 1.0's (its number and string conversions, sections 4.2 and 4.4).
const CLI = join(__dirname, "..", "src", "cli.js");
const DOM = "import matlab.io.xml.dom.*";
const XPATH = "import matlab.io.xml.xpath.*";
const run = (lines: string[], files: Record<string, string> = {}) => {
  const dir = mkdtempSync(join(tmpdir(), "sb-mxml-"));
  for (const [f, s] of Object.entries(files)) writeFileSync(join(dir, f), s);
  writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
  const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return { out: r.stdout, dir };
};
const HEAD = '<?xml version="1.0" encoding="UTF-16" standalone="no" ?>';
const each = (code: string) => `try, ${code}; disp('no error'), catch err, disp(err.message), end`;

test("matlab.io.xml.dom: names through import, in full and by dots; nodes are handles", () => {
  assert.equal(run([
    "d = matlab.io.xml.dom.Document('ship');",
    DOM,
    "s = d.getDocumentElement; mast = createElement(d, \"mast\"); same = mast;",
    "s.appendChild(mast); same.setAttribute('height', '12 m');",
    "disp(getAttribute(mast, \"height\")); disp(size(getAttribute(mast, 'width'))); disp(same == mast); disp(s ~= mast)",
    "disp(isa(mast, 'matlab.io.xml.dom.Element')); disp(isa(mast, 'matlab.io.xml.dom.Node')); disp(isa(mast, 'handle')); disp(isvalid(mast))",
    "l = getElementsByTagName(d, '*'); disp(l.Length); appendChild(s, createElement(d, 'keel')); disp(l.Length)",
    "z = getNextSibling(d); disp(isempty(z)); k = getChildren(s); disp(size(k)); disp(class(k)); disp(getTagName(k(end)))",
    "for n = k, fprintf('%s ', n.TagName), end, fprintf('\\n')",
    "k(3) = s; disp(size(k)); k(1:2) = []; disp(isequal(k, s)); disp(size([k; s]))",
  ]).out, "12 m\n     0     0\n   1\n   1\n   1\n   1\n   1\n   1\n     2\n     3\n   1\n     1     2\nmatlab.io.xml.dom.Element\nkeel\nmast keel \n     1     3\n   1\n     2     1\n");
});

test("matlab.io.xml.dom: display", () => {
  assert.equal(run([
    DOM, "d = parseString(Parser, '<cup size=\"3\">tea<!-- hot --></cup>');", "cup = getDocumentElement(d)", "k = getChildren(cup)", "e = [cup cup]",
    "f = getElementByID(d, 'none')",
  ]).out, "\ncup = \n\n  Element with properties:\n\n          TagName: 'cup'\n    HasAttributes: 1\n      TextContent: 'tea'\n         Children: [1×2 matlab.io.xml.dom.Node]\n\n" +
    "\nk = \n\n  1×2 heterogeneous Node (Text, Comment) array with properties:\n\n    Length\n    TextContent\n\n" +
    "\ne = \n\n  1×2 Element array with properties:\n\n    TagName\n    HasAttributes\n    TextContent\n    Children\n\n" +
    "\nf = \n\n  0×0 Element array with properties:\n\n    TagName\n    HasAttributes\n    TextContent\n    Children\n\n");
});

test("matlab.io.xml.dom: the tree's methods", () => {
  assert.equal(run([
    DOM, "d = parseString(Parser, '<r><a/>t1<b x=\"1\"/><!--c--><?go now?><![CDATA[<z>]]></r>'); r = getDocumentElement(d); b = item(getElementsByTagName(d, 'b'), 0);",
    "n = getFirstChild(r); while ~isempty(n), fprintf('%d:%s:%s ', getNodeType(n), getNodeName(n), getNodeValue(n)); n = getNextSibling(n); end, fprintf('\\n')",
    "disp(getTextContent(r)); disp(getChildElementCount(r)); disp(getTagName(getPreviousElementSibling(b))); disp(size(getNextElementSibling(b)))",
    // (DOM Level 3 Core: 1 disconnected, 2 preceding, 4 following, 8 contains, 16 contained by)
    "disp([compareDocumentPosition(b, r), compareDocumentPosition(r, b), compareDocumentPosition(b, getFirstChild(r)), compareDocumentPosition(r, r), compareDocumentPosition(r, getAttributeNode(b, 'x'))])",
    "disp(bitand(compareDocumentPosition(r, createElement(d, 'q')), r.DOCUMENT_POSITION_DISCONNECTED))",
    "c = cloneNode(r, true); disp([isEqualNode(c, r), isSameNode(c, r), isempty(getParentNode(c)), hasChildNodes(cloneNode(r, false))])",
    "g = createDocumentFragment(d); appendChild(g, createElement(d, 'f')); appendChild(g, createElement(d, 'g')); replaceChild(r, g, b); disp([getChildElementCount(r), getLength(g)])",
    "insertBefore(r, b, getFirstChild(r)); disp(getTagName(getFirstElementChild(r))); removeChild(r, b); disp(getTagName(getFirstElementChild(r)))",
    "t = createTextNode(d, '0123456789'); u = splitText(t, 4); disp(getData(t)); disp(u.Length); deleteData(u, 1, 3); insertData(u, 1, '--'); disp(getData(u)); disp(substringData(u, 2, 99))",
    "p = getDocumentElement(Document('p')); q = getOwnerDocument(p); appendChild(p, importNode(q, r)); disp(getElementsByTagName(q, 'g').getLength)",
    "e = createElement(d, 'e'); appendChild(e, createTextNode(d, 'x')); appendChild(e, createTextNode(d, '')); appendChild(e, createTextNode(d, 'y')); normalize(e); disp(getLength(getChildNodes(e))); disp(normalize([1 2 3])); disp(insertBefore('wall', 'll', 'x')); disp(r.insertBefore(b, []) == getLastChild(r))",
  ]).out, "1:a: 3:#text:t1 1:b: 8:#comment:c 7:go:now 4:#cdata-section:<z> \nt1<z>\n     2\na\n     0     0\n    10    20     2     0    20\n     1\n   1   0   1   0\n" +
    "     3     0\nb\na\n0123\n     6\n4--89\n-89\n     1\n     1\n    -1     0     1\nwaxll\n   1\n");
});

test("matlab.io.xml.dom: parsing, and what it refuses", () => {
  const bad = ["<a><b></a>", "", "<a/><a/>", "<a x='1' x='2'/>", "<p:a/>", "<a>&what;</a>", "<!DOCTYPE a [<!ENTITY e 'v'>]><a>&e;</a>", "<!DOCTYPE a SYSTEM 'a.dtd'><a/>"];
  assert.equal(run([
    DOM, ...bad.map((s) => each(`parseString(Parser, "${s}")`)),
    each("parseString(Parser, 3)"), each("parseFile(Parser, 'none.xml')"), each("parseString(Parser)"), each("item(5, 0)"),
    "p = Parser; p.Configuration.Comments = false; p.Configuration.LoadExternalDTD = false; p.Configuration.Namespaces = false;",
    "d = parseString(p, \"<!DOCTYPE a SYSTEM 'a.dtd'><p:a><!--c-->1&#50;&lt;</p:a>\"); disp(getTextContent(getDocumentElement(d))); disp(d.getDoctype.SystemID)",
    "p.Configuration.DisallowDoctype = true;", each("parseString(p, '<!DOCTYPE a><a/>')"),
    "d = parseString(Parser, \"<!DOCTYPE a [<!ATTLIST a k ID #IMPLIED>]><a k='7'/>\"); disp(getTagName(getElementByID(d, '7')))",
    "d = parseFile(Parser, 'in.xml'); disp(double(getTextContent(getDocumentElement(d)))); disp(d.XMLEncoding); disp(strncmp(d.DocumentURI, 'file:///', 8))",
  ], { "in.xml": "<?xml version='1.0' encoding='US-ASCII'?>\n<a>&#8364;</a>\n" }).out, [
    "XML parse error at line 1, column 9: mismatched tag.", "XML parse error at line 1, column 1: no element found.",
    "XML parse error at line 1, column 5: junk after document element.", "XML parse error at line 1, column 10: duplicate attribute.",
    "XML parse error at line 1, column 1: the namespace prefix 'p' is not declared.", "XML parse error at line 1, column 4: undefined entity.",
    "A reference to an entity the document declares (&e;) is not supported in Sagebrush yet.",
    "Loading an external DTD (set the parser's Configuration.LoadExternalDTD to false to ignore it) is not supported in Sagebrush yet.",
    "The XML markup must be a character vector or a string scalar.", "Unable to open the file 'none.xml'.", "Not enough input arguments.",
    "Undefined function 'item' for input arguments of type 'double'.", "12<", "a.dtd",
    "XML parse error at line 1, column 12: a document type declaration is not allowed (DisallowDoctype is true).", "a", "        8364", "US-ASCII", "   1", ""].join("\n"));
});

test("matlab.io.xml.dom: namespaces (DOM Level 3 Core, appendix B)", () => {
  assert.equal(run([
    DOM, "d = Document('urn:one', 'root'); r = getDocumentElement(d); a = createElementNS(d, '', 'in'); b = createElement(d, 'in'); appendChild(r, a); appendChild(r, b);",
    "disp([isDefaultNamespace(r, 'urn:one') isDefaultNamespace(a, 'urn:one') isDefaultNamespace(a, '') isDefaultNamespace(b, 'urn:one')])",
    "p = Document('urn:a', 'p:x'); x = getDocumentElement(p); disp(isDefaultNamespace(x, 'urn:a')); disp(isDefaultNamespace(x, ''))",
    // (an element's own namespace comes before an attribute that declares its prefix otherwise)
    "y = createElementNS(p, 'urn:a', 'p:y'); setAttributeNS(y, 'http://www.w3.org/2000/xmlns/', 'xmlns:p', 'urn:c'); disp(lookupNamespaceURI(y, 'p'))",
    // (declaring the attribute's prefix would take the element into urn:b)
    "z = createElementNS(p, 'urn:a', 'p:z'); appendChild(x, z); setAttributeNS(z, 'urn:b', 'p:k', '1');", each("writeToString(DOMWriter, p)"),
  ]).out, "   1   0   1   1\n   0\n   0\nurn:a\nTwo namespaces have the prefix 'p' in <p:z>.\n");
});

test("matlab.io.xml.dom: writing", () => {
  const { out, dir } = run([
    DOM, "d = Document('m'); r = getDocumentElement(d); setAttribute(r, 'k', 'a<b & \"c\"');",
    "appendChild(r, createTextNode(d, ['1 & ' char(233) char(8364)])); appendChild(r, createCDATASection(d, 'x]]>y')); appendChild(r, createElement(d, 'n')); appendChild(d, createComment(d, 'end'));",
    "disp(double(sum(char(writeToString(DOMWriter, d)) > 127))); w = DOMWriter; w.Configuration.XMLDeclaration = false; writeToFile(w, d, 'u.xml'); writeToFile(w, d, 'l.xml', 'ISO-8859-1');",
    "e = parseString(Parser, writeToString(DOMWriter, d)); disp(getAttribute(getDocumentElement(e), 'k')); disp(strcmp(getTextContent(getDocumentElement(e)), getTextContent(r)))",
    "w.Configuration.BOM = true; writeToFile(w, Document('z'), 'b.xml', 'UTF-16BE');",
    // (a namespace without an attribute that declares it is declared: DOM Level 3 Core, appendix B.1)
    "n = Document('urn:one', 'root'); q = getDocumentElement(n); appendChild(q, createElementNS(n, 'urn:one', 'in')); appendChild(q, createElementNS(n, 'urn:two', 't:out')); setAttributeNS(q, 'urn:two', 't:v', '5');",
    "disp(writeToString(DOMWriter, n)); disp(isempty(lookupPrefix(q, 'urn:two'))); disp(isDefaultNamespace(n, 'urn:one'))",
    "f = FileWriter('f.txt'); write(f, \"a\" + newline); w.Configuration.BOM = false; write(w, n, f);", each("write(f, 1)"), each("FileWriter('f.txt')"), "close(f);", each("write(f, 'x')"),
    each("w.Configuration.FormatPrettyPrint = true"), "w.Configuration.SplitCDATASections = false;", each("writeToString(w, d)"),
    each("writeToString(DOMWriter, Document('a', 'a', '', 'a.dtd'))"),
  ]);
  const ns = '<root t:v="5" xmlns="urn:one" xmlns:t="urn:two"><in/><t:out/></root>';
  assert.equal(out, `     2\na<b & "c"\n   1\n${HEAD}${ns}\n   1\n   1\n` + [
    "The text must be a character vector or a string scalar.", "The file 'f.txt' is open in another FileWriter: close that one first.", "The FileWriter is closed.",
    "FormatPrettyPrint = true is not supported in Sagebrush yet.",
    "A CDATA section holds ']]>' or a character the encoding does not have, and SplitCDATASections is false.",
    "Writing a document type (set the writer's Configuration.DTD to false to leave it out) is not supported in Sagebrush yet.", ""].join("\n"));
  const body = (euro: string) => `<m k="a&lt;b &amp; &quot;c&quot;">1 &amp; é${euro}<![CDATA[x]]]]><![CDATA[>y]]><n/></m><!--end-->`;
  assert.equal(readFileSync(join(dir, "u.xml"), "utf8"), body("€"));
  assert.equal(readFileSync(join(dir, "l.xml"), "latin1"), body("&#x20AC;"));
  assert.deepEqual([...readFileSync(join(dir, "b.xml"))], [0xfe, 0xff, 0, 60, 0, 122, 0, 47, 0, 62]);
  assert.equal(readFileSync(join(dir, "f.txt"), "utf8"), "a\n" + ns);
});

test("matlab.io.xml.xpath: expressions", () => {
  const exprs: [string, string][] = [
    ["//w", "red"], ["count(//w)", "3"], ["//w[2]", "blue"], ["(//w)[last()]", "gold"], ["/c/g[2]/@n", "9"], ["//g[@n > 5]/w", "gold"],
    ["//w[.='blue']/preceding-sibling::w", "red"], ["name(//w[1]/ancestor::*[1])", "g"], ["count(//g[1]/following::node())", "5"], ["//k:u", "far"],
    ["//u", ""], ["local-name(//*[last()][namespace-uri()='urn:k'])", "u"], ["count(//w | //g | //w)", "5"], ["//g/w = 'gold'", "true"], ["//g/w != 'gold'", "true"],
    ["1 div 4", "0.25"], ["1 div 0", "Infinity"], ["0 div 0", "NaN"], ["-7 mod 3", "-1"], ["2 + 3 * 4 - 1", "13"], ["round(-3.5)", "-3"], ["round(3.5)", "4"], ["0.0000125", "0.0000125"],
    ["123456789012", "123456789012"], ["substring('abcdef', 2.5, 2)", "cd"], ["substring('abcdef', 0, 3)", "ab"], ["substring('abcdef', 5)", "ef"], ["translate('banana', 'an', 'o')", "booo"],
    ["normalize-space('  p   q ')", "p q"], ["substring-before('k=v', '=')", "k"], ["substring-after('k=v', '=')", "v"], ["starts-with('ab', '')", "true"], ["number('1e3')", "NaN"], ["string(-(3))", "-3"],
    ["boolean('false')", "true"], ["not(//nothing)", "true"], ["sum(//@n)", "13"], ["concat(floor(-1.5), ceiling(1.2))", "-22"], ["//w[position() mod 2 = 1][2]", ""], ["string-length(/c/g[1])", "7"]];
  const out = run([
    DOM, XPATH, "d = parseString(Parser, \"<c xmlns:k='urn:k'><g n='4'><w>red</w><w>blue</w></g><g n='9'><w>gold</w></g><k:u>far</k:u></c>\"); v = Evaluator;",
    `q = {${exprs.map(([q]) => `'${q.replace(/'/g, "''")}'`).join(", ")}};`, "for i = 1:numel(q), fprintf('%s\\n', evaluate(v, q{i}, d)); end",
  ]).out;
  assert.deepEqual(out.split("\n").slice(0, -1).map((s, i) => [exprs[i]?.[0], s]), exprs);
});

test("matlab.io.xml.xpath: result types, contexts and errors", () => {
  assert.equal(run([
    XPATH, "v = Evaluator; t = @(q, k) evaluate(v, q, 'n.xml', k);", "disp(t('//i', EvalResultType.Number)); disp(t('//j', EvalResultType.Number)); disp(t('//i', EvalResultType.Boolean)); disp(t('//j', EvalResultType.Boolean))",
    "s = t('//i', EvalResultType.NodeSet); disp(class(s)); disp(size(s)); disp(evaluate(v, '.', s(2))); disp(evaluate(v, '../i[1]', s(2))); disp(class(evaluate(v, '//i', s(1))))",
    "n = t('//i[2]', EvalResultType.Node); disp(n == s(2)); disp(isempty(t('//j', EvalResultType.Node))); disp(numel(t('//j', EvalResultType.NodeSet)))",
    "c = compileExpression(v, 'count(//i)'); disp(c.Source); disp(evaluate(v, c, 'n.xml'))",
    ...["//", "f()", "$a", "count(3)", "//z:i", "key(''a'', 1)", "1 1"].map((q) => each(`evaluate(v, '${q}', 'n.xml')`)), each("t('1 + 1', EvalResultType.Node)"), each("evaluate(v, '1', 'n.xml', 'Node')"),
    each("matlab.io.xml.transform.Transformer()"),
  ], { "n.xml": "<o><i>2.5</i><i>8</i></o>" }).out, ["    2.5000", "   NaN", "   1", "   0", "matlab.io.xml.dom.Element", "     1     2", "8", "2.5", "string", "   0", "   1", "     0", "count(//i)", "2",
    "XPath expression '//': unexpected end.", "XPath expression 'f()': unknown function 'f'.", "XPath expression '$a': variables are not supported.",
    "XPath expression 'count(3)': a node-set is needed where the expression gives a string, number or boolean.", "XPath expression '//z:i': the namespace prefix 'z' is not declared.",
    "XPath expression 'key('a', 1)': the function key, which XSLT adds to XPath, is not supported in Sagebrush yet.", "XPath expression '1 1': unexpected '1'.",
    "XPath expression '1 + 1' gives no nodes: its value is a string, number or boolean.", "evaluate: the result type must be a matlab.io.xml.xpath.EvalResultType member.",
    "matlab.io.xml.transform.Transformer (XSLT) is not supported in Sagebrush yet.", ""].join("\n"));
});
