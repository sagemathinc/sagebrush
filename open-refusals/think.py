import sys
p=sys.argv[1];s=open(p).read();a="  if (calls) chunks.push("
if "o.think" not in s.split("const H = startHost")[0]:
    assert a in s
    s=s.replace(a,'  if (o.think) chunks.push(ch({ role: "assistant", reasoning: o.think, reasoning_details: [{ type: "reasoning.text", text: o.think, signature: `sig-${o.think}`, index: 0 }] }));\n'+a,1);open(p,"w").write(s)
