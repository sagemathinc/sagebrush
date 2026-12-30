# Files open for writing: text files' positions, truncation, line ends and byte-order marks, appenders, several handles
# on one file, renames and removals under an open file, buffering, codecs.open, and bytearray's and list's slices.
# test/text-files.test.ts; the .out is CPython 3.14.10's. The rows are the issues' own; the five generators' sessions
# are printed as checksums, ten a line (python3 test/text_file_cases.py fuzz NAME SEED prints one session).
import codecs, json, os, random, sys, tempfile, warnings, zlib
warnings.simplefilter("ignore")
os.chdir(tempfile.mkdtemp())


def B(p="p"):
    with open(p, "rb") as f:
        return f.read()


def W(b, p="p"):
    with open(p, "wb") as f:
        f.write(b)


def t(name, f):
    try:
        print(name, repr(f()))
    except Exception as e:
        print(name, type(e).__name__, e)


# #15565, #14252: positions and sizes are bytes
h=open('p','w+',encoding='utf-8'); h.write('é'*5000); end=h.seek(0,2); print(end,h.truncate(end+4096)); h.seek(0); r=h.read(); print(len(r)); h.close(); print(len(B()))
h=open('p','w+',encoding='utf-8',newline='\r\n'); h.write('é\n'*12000); h.seek(0); h.read(36000); h.seek(0); h.read(10000); print(h.truncate()); h.close(); print(len(B()))
W(b'abcdefghij'); h=open('p','r+',encoding='utf-8'); h.write('café'); print(h.truncate(7),h.truncate(5)); h.close(); print(B())
W(json.dumps({"city":"MontrealX"}).encode()); h=open('p','r+',encoding='utf-8'); json.dump({"city":"Montréal"},h,ensure_ascii=False); h.truncate(len(json.dumps({"city":"Montréal"},ensure_ascii=False).encode())); h.close(); print(B(), json.load(open('p',encoding='utf-8')))
W('abcdefghij'.encode('utf-16')); h=open('p','r+',encoding='utf-16'); h.write('café'); print(h.truncate(13)); h.close(); print(B())
W(b'hello world'); h=open('p','r+'); print(h.truncate(5)); h.close(); print(B())
h=open('p','r+'); h.truncate(9); h.close(); print(B())

# #22486, #14316: a write changes only the bytes it covers; an appender reads the file
open('f','wb').write(b'ab\r\ncd\r\nef\r\n')
with open('f','r+') as f: f.write('X')
print(B('f'))
open("p","w").write("xy"); h=open("p","a+"); h.write("ab"); h.seek(0); print(h.tell(),repr(h.read())); h.close(); print(B('p'))
open('f','wb').write(b'a\rb\r\nc\n')
h=open('f','a+'); print(h.tell()); h.write('z\r\n'); h.seek(0); print(repr(h.read())); h.seek(2); print(repr(h.readline()), h.tell(), repr(h.readline())); h.close(); print(B('f'))
h=open('f','w+'); h.write('h\u00e9llo\nx'); h.seek(0); print(h.read(2), h.tell(), os.path.getsize('f')); h.truncate(); print(h.read()); h.seek(0); print(repr(h.read()), repr(h)); h.close(); print(B('f'))
h=open('f','r+'); print(h.readline(),h.truncate(3)); h.seek(0,2); h.write('Q'); h.close(); print(B('f'))
h=open('f','w+',encoding='utf-16'); h.write('ab'); h.seek(0); print(h.read()); h.write('c'); h.seek(0); print(h.read()); h.close(); print(B('f'))
open('f','wb').write(b'\xff\xfeabc'); h=open('f','r+'); h.write('Z'); h.close(); print(B('f'))
try: open('f','r+').read()
except Exception as e: print(type(e).__name__, e)
h=open('f','x+t') if not os.path.exists('f') else open('g','x+t'); print(h.mode, h.buffer.mode, list(h), h.newlines, h.line_buffering); h.close(); print(h.closed)

# #14252: truncate() alone
open('f','wb').write(b'abcdef')
h=open('f','r+b'); print(h.truncate(3), B('f')); h.close(); print(B('f'))
h=open('f','r+b'); print(h.truncate(5), h.tell(), h.read()); h.close(); print(B('f'))
h=open('f','wb'); h.write(b'xy'); print(h.truncate(4), h.tell()); h.write(b'z'); h.close(); print(B('f'))
h=open('f','wb'); print(h.truncate(4)); h.close(); print(B('f'))
h=open('f','w'); h.write('q'); print(h.truncate(4)); h.close(); print(B('f'))
h=open('f','w'); print(h.truncate(4)); h.close(); print(B('f'))

# the other issues, each with its number
def a():
    W(b'old', 'p'); w=open('q','w'); w.write('AAA'); os.replace('q','p'); w.close(); return B('p'),os.path.exists('q')
t('#14444',a)
def a():
    W(b'old', 'p'); w=open('q','wb'); w.write(b'AAA'); os.replace('q','p'); w.close(); return B('p'),os.path.exists('q')
t('#14444 bytes',a)
def a():
    w=open('q2','w'); w.write('AAA'); w=None; os.replace('q2','p'); return B('p'),os.path.exists('q2')
t('#14444 dropped',a)
for m in('w+','wb','w'):
    def a():
        f=open('p',m); f.truncate(1); f.close(); return B('p')
    t(('#14443',m),a)
def a():
    W(b'xy\r\nz', 'p'); f=open('p'); f.read(3); return f.tell()
t('#14462',a)
def a():
    W(b'xy', 'p'); h=open('p','a+'); h.seek(0); return h.read(), h.write('Q'), h.seek(0), h.read(), h.tell()
t('#9703',a)
def a():
    f=open('p','w'); g=open('p','w'); f.write('12345'); g.write('1'); g.close(); f.close(); return B('p')
t('#14464',a)
def a():
    W(b'x'*17, 'p'); f=open('p','a'); r=f.tell(); f.write('ab'); return r,f.tell(),f.seek(0,2)
t('#14461',a)
for m,k,x in(('ab',0,b'Z'),('wb',0,b'Z'),('w',1,'a\nb'),('a',1,'a\nb'),('ab',-1,b'Z'*9000),('w',-1,'z'*9000)):
    def a():
        W(b'xy', 'p'); f=open('p',m,buffering=k); f.write(x); r=os.stat('p').st_size; f.close(); return r,len(B('p'))
    t(('#14345',m,k),a)
def a():
    W(b'xy', 'p'); f=open('p','a'); f.truncate(1); f.close(); return B('p')
t('#14342',a)
def a():
    f=open('p','w',encoding='utf-16'); f.write('ab'); f.close(); f=open('p','a',encoding='utf-16'); f.write('c'); f.flush(); f.write('d'); f.flush(); f.close(); return B('p')
t('#2797',a)
def a():
    W(b'', 'p'); f=open('p','a',newline='\r\n'); f.write('A\n'); f.flush(); f.write('B\n'); f.close(); return B('p')
t('#14343',a)
def a():
    f=open('p','w',encoding='utf-16'); f.write('ab'); f.close(); f=open('p',encoding='utf-16'); f.read(1); return f.tell()
t('#14403',a)
def a():
    W(b'xy', 'p'); f=open('p','ab'); f.write(b'z'*131073); r=f.tell(),os.stat('p').st_size; f.close(); return r
t('#14402',a)
def a():
    W(b'abc', 'p'); f=open('p','r+'); f.truncate(1); f.close(); x=B('p'); f=open('p','r+b'); f.truncate(9); f.close(); return x,B('p')
t('#14252',a)
def a():
    W(b'abcdef')
    f = codecs.open('p', 'r+', 'utf-8'); f.read(1); f.write('x'); f.close()
    return B()
t('codecs.open r+', a)
def a():
    d = os.getcwd(); os.mkdir('sub'); f = open('here', 'w'); f.write('1'); os.chdir('sub'); f.write('2'); f.close(); os.chdir(d)
    return B('here'), os.listdir('sub')
t('chdir', a)
def a():
    os.mkdir('d1'); f = open('d1/x', 'w'); f.write('1'); os.rename('d1', 'd2'); f.close()
    return B('d2/x'), os.path.exists('d1')
t('a renamed folder', a)
def a():
    f = open('gone', 'w'); f.write('1'); os.remove('gone'); f.close()
    return os.path.exists('gone')
t('removed', a)
def a():
    f = open(b'by', 'w'); f.write('1'); f.close(); g = open(b'by', 'rb')
    return f.name, g.name, g.read(), open(b'by').name, open(b'by', 'r+').name
t('#13691', a)
def a():
    os.rename('no-such', 'other')
t('os.rename', a)
def a():
    b = bytearray(b'ab'); c = b; b += b'cd'; b[1:3] = b'XY'; b[4:] = b'tail'; b[:0] = b'<'
    return c, c is b
t('bytearray', a)
def a():
    b = bytearray(b'ab')
    b += b
t('bytearray += itself', a)
def a():
    x = [1, 2, 3]; x[:] = range(150000); y = x[:]; y[1:-1] = [7] * 200000; x[5:150005] = [1] * 149995; y[:200000] = []
    return len(x), x[4], x[5], x[-1], y
t('#12471', a)


# the generators
def show(x): return repr(x) if len(repr(x))<200 else "%s len %d hash %d"%(type(x).__name__,len(x),sum((i+1)*ord(c) for i,c in enumerate(x))%1000003)
def text(r,big):
    n = r.choice([0,1,2,3,5,9]) if not big else r.choice([3000,9000,20000])
    return "".join(r.choice(["a","b","\n","\r","\r\n","\u00e9","\u20ac","z","\U0001f600"] if not big else ["a","b","\n","\r\n","\u00e9","word "]) for _ in range(n))
p = 'cf'
encs=['utf-8','utf-8-sig','utf-16','utf-16-le','utf-32','utf-32-be','latin-1','ascii','cp1252']
# one file per open file, as one descriptor: its permissions, removal, byte names, the order of what several write
class Index:
    def __init__(self, v): self.v = v
    def __index__(self): return self.v
class Radd:
    def __radd__(self, o): return 'radd'
def a():
    W(b'x'*3); os.chmod('p', 0o200); f=open('p','wb'); f.write(b'1'); f.close(); f=open('p','ab'); f.seek(0); f.write(b'X'); f.close(); os.chmod('p', 0o600); return B()
t('write-only permissions', a)
def a():
    f=open('p','w',buffering=4); f.write('ABCD'); n=os.path.getsize('p'); f.buffer.write(b'zz'); f.close(); return n,B()
t('text then its buffer', a)
def a():
    f=open('p','w'); f.write('A'); f=None; open('p','a').write('Z'); return B()
t('dropped, then a statement appends', a)
def a():
    W(b''); f=open('p','a'); f.write('A'); f=None; g=open('p','a'); g.write('B'); g.close(); return B()
t('two appenders, the first dropped', a)
def a():
    f=open('p','w+b'); f.write(b'hello'); os.remove('p'); f.seek(1); r=f.read(2); f.write(b'zz'); f.seek(0); return r,f.read(),f.tell(),os.path.exists('p')
t('removed while open', a)
def a():
    W(b'a\rb'); f=open('p'); g=open('p','r+'); r=[]
    for h in (f,g): h.read(2); r.append(h.tell()); h.seek(0)
    f.seek(r[1]); g.seek(r[0]); return r,f.read(),g.read()
t('a position of a read-only file in one to update', a)
def a():
    W('ab\u00e9d'.encode('utf16')); f=open('p',encoding='utf16'); f.read(2); c=f.tell(); g=open('p','r+',encoding='utf16'); g.seek(c); return c,f.read(),g.read()
t('and in UTF-16', a)
def a():
    W(b'ab\n'); f=open('p'); r=f.readlines(Index(3)); return r,f.tell()
t('readlines(hint) by __index__', a)
def a():
    W(b'abcdef'); f=open('p','r+'); f.truncate(Index(2)); f.close(); r=B(); os.chmod('p', 0o200); f=open('p','a'); f.truncate(1); f.close(); os.chmod('p', 0o600); return r,B()
t('truncate by __index__, write-only', a)
def a():
    W(b'abc'); f=open('p','r+b')
    try: f.seek(-6,2)
    finally: f.close()
t('a seek before the start', a)
def a():
    W(b'abc\n'*5); f=open('p','r+'); f.readlines(); f.reconfigure(newline=''); r=f.read(); f.close(); return r
t('reconfigure at the end', a)
def a():
    f=open('p','w+'); f.write('one\ntwo\n'); n=f.buffer.tell(); f.seek(0); r=f.readline(),f.tell(),f.buffer.tell(); f.close(); return n,r
t('the buffer has what the text gave it', a)
def a():
    W(b'one\ntwo\n'); f=open('p','a+'); f.seek(0); r=f.readline(),f.tell(),f.read(),f.tell(); f.write('x'); r+=f.tell(),; f.close(); return r,B()
t('a+ tells after reading', a)
def a():
    r=[]
    for e in ('utf-8','latin-1','utf16','cp1252'):
        r.append((codecs.getwriter(e) is codecs.getwriter(e), codecs.getreader(e) is codecs.getreader(e), codecs.getwriter(e) is codecs.getwriter('ascii')))
        with codecs.open('p','w+',e) as f: r.append((isinstance(f.writer,codecs.getwriter(e)), isinstance(f.reader,codecs.getreader(e))))
    return r, codecs.getreader('UTF8') is codecs.getreader('utf-8'), codecs.getreader('iso8859-1') is codecs.getreader('latin-1')
t('a codec class is one class', a)
def a():
    b=bytearray(b'a'); b+=Radd(); return b
t("bytearray += asks __radd__", a)
def a():
    W(b'ab\ncdef\ngh'); r=[]
    for m in ('r','r+'):
        with open('p',m) as f: r.append([f.readline(n) for n in (0,1,1,1,Index(3),-1,5,5)])
    for m in ('r','r+'):
        with open('p',m) as f:
            r.append(f.read(Index(2)))
            try: f.readline(None)
            except TypeError as e: r.append(str(e))
    return r
t('readline(size)', a)
W(b'abc'); W(b'','p2')
for m in ('r','r+','rb','w','r+b','wb','a','ab+'):
    h=open('p2' if 'w' in m else 'p',m); h.close(); out=[]
    for k,x in (('read',()),('readline',()),('readlines',()),('seekable',()),('readable',()),('writable',()),('tell',()),('seek',(0,)),('truncate',()),('flush',()),('isatty',()),('__iter__',()),('__next__',()),('__enter__',()),('write',(b'x',)),('write',('x',)),('read1',()),('readinto',(bytearray(2),)),('writelines',([],))):
        try: v=getattr(h,k)(*x); out.append((k,v if v is None or type(v) in (bool,int,str,bytes,list) else type(v).__name__))
        except Exception as e: out.append((k,type(e).__name__)+(() if isinstance(e,AttributeError) else (str(e),)))
    print('closed',m,out)

al=['a','b\n','\r\n','\r','é','中','😀','\x0b','\u2028','xyz ','\n']
def cs(R,n): return ''.join(R.choice(al) for _ in range(R.randrange(n)))
def tree(d):
    o={}
    for b,_,fs in os.walk(d):
        for f in fs:
            fd=os.open(os.path.join(b,f),os.O_RDONLY); o[os.path.relpath(os.path.join(b,f),d)]=os.read(fd,1<<20); os.close(fd)
    return sorted((k,v if len(v)<80 else (len(v),hash_(v))) for k,v in o.items())
def hash_(v):
    h=0
    for x in v[::7]: h=(h*31+x)%1000003
    return h


def positions(seed, say):
    r=random.Random(seed); r2=r.random
    enc=r.choice([None,None,"utf-8","utf-8-sig","latin-1","utf-16","utf-16-le","utf-32"])
    errs=r.choice([None,None,"replace","surrogateescape"])if enc!="latin-1" else "replace"
    nl=r.choice([None,None,None,"","\n","\r","\r\n"])
    mode=r.choice(["r+","r+","a+","a+","w+"])
    big=r2()<0.15
    data=text(r,big).encode(enc or "utf-8","replace")
    if r2()<0.1: data+=b"\xff\xfe"
    with open("f","wb") as g: g.write(data)
    out=[]; cookies=[0]
    try: f=open("f",mode,encoding=enc,errors=errs,newline=nl)
    except Exception as e: say(seed,"open",type(e).__name__); return
    for _ in range(r.randint(2,12)):
        op=r.choice(["read","read","readn","readline","write","write","seek","seek","seekend","seekcur","tell","tell","trunc","truncn","flush","next","size","lines","peer"])
        big2=big and r2()<0.3
        a=text(r,big2); n=r.choice([0,1,2,3,7,5000]); ck=r.random()
        try:
            if op=="read": v=f.read()
            elif op=="readn": v=f.read(n)
            elif op=="readline": v=f.readline()
            elif op=="write": v=f.write(a)
            elif op=="seek": v=f.seek(cookies[int(ck*len(cookies))])
            elif op=="seekend": v=f.seek(0,2)
            elif op=="seekcur": v=f.seek(0,1)
            elif op=="tell": v=f.tell(); cookies.append(v)
            elif op=="trunc": v=f.truncate()
            elif op=="truncn": v=f.truncate(n)
            elif op=="flush": v=f.flush()
            elif op=="next": v=next(f,None)
            elif op=="lines": v="".join(f.readlines())
            elif op=="peer":
                f.flush(); v=B("f").decode("latin-1")
            else: f.flush(); v=os.path.getsize("f")
            out.append(op+" "+show(v))
        except Exception as e: out.append(op+" "+type(e).__name__)
    try: f.close()
    except Exception as e: out.append("close "+type(e).__name__)
    say(seed,mode,enc,errs,repr(nl),"|","; ".join(out),"|",show(B("f").decode("latin-1")))


def modes(seed, say):
    r=random.Random(seed); r2=r.random
    enc=r.choice([None,None,"utf-8","utf-8-sig","latin-1","utf-16","utf-16-le","utf-32"])
    errs=r.choice([None,None,"replace","surrogateescape"])if enc!="latin-1" else "replace"
    nl=r.choice([None,None,None,"","\n","\r","\r\n"])
    mode=r.choice(["r","r","r","w","a","x","r+","a+","w+"])
    big=r2()<0.15
    data=text(r,big).encode(enc or "utf-8","replace")
    if r2()<0.1: data+=b"\xff\xfe"
    with open("f","wb") as g: g.write(data)
    out=[]; cookies=[0]
    if mode=="x": os.remove("f")
    if r2()<0.5:
        with open("f",r.choice(["r","a","r+"]) if mode!="x" else "w",encoding=enc,errors=errs,newline=nl) as g:
            try:
                if g.readable(): g.readline(); cookies.append(g.tell())
                else: g.write("caf\u00e9\n"); cookies.append(g.tell())
            except Exception as e: out.append("pre "+type(e).__name__)
        if mode=="x": os.remove("f")
    try: f=open("f",mode,encoding=enc,errors=errs,newline=nl)
    except Exception as e: say(seed,"open",type(e).__name__); return
    for _ in range(r.randint(2,12)):
        op=r.choice(["read","read","readn","readline","write","write","seek","seek","seekend","seekcur","tell","tell","trunc","truncn","flush","next","size","lines","peer"])
        big2=big and r2()<0.3
        a=text(r,big2); n=r.choice([0,1,2,3,7,5000]); ck=r.random()
        try:
            if op=="read": v=f.read()
            elif op=="readn": v=f.read(n)
            elif op=="readline": v=f.readline()
            elif op=="write": v=f.write(a)
            elif op=="seek": v=f.seek(cookies[int(ck*len(cookies))])
            elif op=="seekend": v=f.seek(0,2)
            elif op=="seekcur": v=f.seek(0,1)
            elif op=="tell": v=f.tell(); cookies.append(v)
            elif op=="trunc": v=f.truncate()
            elif op=="truncn": v=f.truncate(n)
            elif op=="flush": v=f.flush()
            elif op=="next": v=next(f,None)
            elif op=="lines": v="".join(f.readlines())
            elif op=="peer":
                f.flush(); v=B("f").decode("latin-1")
            else: f.flush(); v=os.path.getsize("f")
            out.append(op+" "+show(v))
        except Exception as e: out.append(op+" "+type(e).__name__)
    try: f.close()
    except Exception as e: out.append("close "+type(e).__name__)
    say(seed,mode,enc,errs,repr(nl),"|","; ".join(out),"|",show(B("f").decode("latin-1")))


def codecs_(seed, say):
    R=random.Random(seed); e=R.choice(encs); er=R.choice(['strict','replace','ignore','strict'])
    data=cs(R,60).encode(e,'ignore') if R.random()<.8 else bytes(R.randrange(256) for _ in range(R.randrange(30)))
    if R.random()<.1: data=data*30
    open(p,'wb').write(data)
    m=R.choice(['r','r+','w','w+','a','a+','r','r+','rb','wb'])
    out=[seed,e,er,m]
    try: f=codecs.open(p,m,e,er)
    except Exception as x: say(out,type(x).__name__,x); return
    for _ in range(R.randrange(1,9)):
        op=R.choice(['read','readn','readline','readln','next','lines','write','wl','seek0','seek','tell','flush','reset','nokeep','trunc'])
        try:
            if op=='read': r=f.read()
            elif op=='readn': r=f.read(R.randrange(0,9))
            elif op=='readline': r=f.readline()
            elif op=='readln': r=f.readline(R.randrange(1,9))
            elif op=='nokeep': r=f.readline(keepends=False)
            elif op=='next': r=next(f)
            elif op=='lines': r=f.readlines()
            elif op=='write': r=f.write(cs(R,5))
            elif op=='wl': r=f.writelines([cs(R,3),cs(R,3)])
            elif op=='seek0': r=f.seek(0)
            elif op=='seek': r=f.seek(R.randrange(12),R.choice([0,0,2]))
            elif op=='trunc': r=f.truncate(R.choice([None,3,7]))
            elif op=='tell': r=f.tell()
            else: r=getattr(f,op)()
        except Exception as x: r=type(x).__name__+': '+str(x)
        out.append((op,r))
    try: f.close()
    except Exception as x: out.append(repr(x))
    out.append((f.closed,f.encoding,f.name==p,open(p,'rb').read()))
    say(ascii(out))


def handles(seed, say):
    r=random.Random(seed); root=os.getcwd(); d=os.path.join(root,"x"+str(seed)); os.makedirs(d+'/s'); os.chdir(d)
    for n in 'pq':
        if r.random()<.7:
            fd=os.open(n,os.O_WRONLY|os.O_CREAT); os.write(fd,b''.join(r.choice([b'ab',b'c\n',b'xyz']) for _ in range(r.randrange(6)))); os.close(fd)
    H=[]; out=[]
    for _ in range(r.randrange(3,14)):
        op=r.choice(['open','open','w','w','w','flush','seek','tell','trunc','close','ren','rm','stat','chdir','read','tree','big'])
        try:
            if op=='open' or not H:
                m=r.choice(['w','a','r+','w+','a+','wb','ab','r+b','w+b','a+b']); b=r.choice([-1,-1,-1,0 if 'b' in m else 1,4000])
                n=r.choice(['p','q','s/t']); H.append((open(n,m,buffering=b),m)); out.append((op,n,m,b)); continue
            f,m=r.choice(H); B='b' in m
            if op=='w' or op=='big':
                t=r.choice(['1','22\n','three','\n4\n']) if op=='w' else r.choice(['Q'*9000,'R\n'*40000,'S'*140000,'T'*131072])
                v=f.write(t.encode() if B else t)
            elif op=='flush': v=f.flush()
            elif op=='seek': v=f.seek(r.randrange(8)) if r.random()<.7 else f.seek(0,2)
            elif op=='tell': v=f.tell()
            elif op=='trunc': v=f.truncate(r.choice([None,0,1,3,9]))
            elif op=='close': v=f.close()
            elif op=='read': v=f.read(r.choice([-1,2])) ; v=v if len(v)<80 else len(v)
            elif op=='ren': a,b=r.choice([('p','q'),('q','p'),('p','s/t'),('s/t','q'),('s','u'),('u','s')]); v=(a,b,os.replace(a,b))
            elif op=='rm': a=r.choice(['p','q','s/t']); v=(a,os.remove(a))
            elif op=='stat': v=[os.path.exists(x) and os.path.getsize(x) for x in ('p','q')]
            elif op=='tree': v=tree(d)
            elif op=='chdir': v=os.chdir(r.choice([d,d+'/s'])) if os.path.isdir(d+'/s') else None
            out.append((op,H.index((f,m)),v))
        except Exception as e: out.append((op,type(e).__name__))
    for f,m in H:
        try: f.close()
        except Exception as e: out.append(('close',type(e).__name__))
    os.chdir(root); say(seed,out,tree(d))

# A file opened only to read, and written by another while it is open: read at the first read, on at its end, and again
# after a seek from the end, as CPython's buffers have it
def changing(label, first, *steps):
    for mode, kw in (("r", {}), ("r", {"newline": ""}), ("rb", {})):
        p = "changing"
        with open(p, "wb") as f:
            f.write(first)
        r, out = open(p, mode, **({} if mode == "rb" else {"encoding": "utf-8"}), **kw), []
        for s in steps:
            if isinstance(s, tuple):
                how, data = s
                if how == "replace":
                    with open(p + ".new", "wb") as f:
                        f.write(data)
                    os.replace(p + ".new", p)
                else:
                    with open(p, how) as f:
                        f.write(data)
            else:
                try:
                    out.append(eval("r." + s) if s != "list" else list(r))
                except Exception as e:
                    out.append(type(e).__name__)
        r.close()
        print(label, mode, kw, ascii(out))
changing("appended before the first read", b"a\n", ("ab", b"b\n"), "read()")
changing("rewritten before the first read, the same size", b"a\n", ("wb", b"b\n"), "read()")
changing("emptied before the first read", b"a\n", ("wb", b""), "read()")
changing("replaced before the first read", b"a\n", ("replace", b"b\n"), "read()")
changing("appended at the end", b"a\n", "read()", ("ab", b"b\nc"), "read()", ("ab", b"d\n"), "readline()", "readline()")
changing("followed by lines", b"a\nb\n", "list", ("ab", "é\n".encode()), "readline()", "readline()", ("ab", b"z\n"), "list")
changing("a last line that goes on", b"a\nb", "readline()", ("ab", b"c\nd\n"), "readline()", "read()")
changing("read again from the start", b"one\n", "read()", ("wb", b"two!\n"), "read(1)", "seek(0)", "read()", "seek(0)", ("ab", b"x"), "read()")
changing("the end is where it is now", b"one\n", ("ab", b"two\n"), "seek(0, 2)", ("ab", b"three\n"), "read()", "tell()")
changing("read past what was there", b"abc", "read(1)", ("ab", b"def"), "read(4)", "read()")
changing("shortened after a read", b"abc\ndef\n", "readline()", "readline()", ("wb", b"x\n"), "readline()", "tell()", "seek(0)", "readline()")
changing("a seek before the first read", "aé\nb\n".encode(), "seek(4)", ("ab", b"c\n"), "read()")
changing("not text any more", b"ab\n", ("wb", b"\xff\n"), "read()")
def moved():
    p = os.path.abspath("relative")
    with open(p, "w") as f:
        f.write("a")
    was = os.getcwd()
    r = open("relative")
    os.mkdir("elsewhere")
    os.chdir("elsewhere")
    with open(p, "a") as f:
        f.write("b")
    os.chdir(was)
    return r.read()
print("a relative path, the folder changed", repr(moved()))


# PR #25658: a file changed while it is open to be read
def A(b):
    with open("f", "ab") as h: h.write(b)
W(b'abc',"f"); r=open('f','rb'); t("changed 4",lambda:r.readline(None))
W(b'abc',"f"); r=open('f'); r.read(1); W(b'XYZ',"f"); t("changed 5",lambda:r.seek(-1)); t("changed 5",r.read)
W(b'abc',"f"); r=open('f'); W(b'abc'+b'x'*8192+b'\xff',"f"); t("changed 6",lambda:r.read(1))
W(b'abc',"f"); r=open('f'); W(b'XY\xc3',"f"); t("changed 6",lambda:r.seek(0,2))
for m in ('r','rb'):
    W(b'abc',"f"); r=open('f',m); r.read(); W(b'XYZd',"f"); t("changed 7",lambda:(r.read(),r.seek(0),r.read()))
    W(b'a'*200000,"f"); r=open('f',m); r.read(1); W(b'B'*200000,"f"); t("changed 8",lambda:(r.seek(150000),r.read(2)))
W(b'a',"f"); r=open('f'); r.read(); W('é'.encode(),"f"); t("changed 9",lambda:r.seek(0,2)); t("changed 9",r.read)
W(b'a\r',"f"); r=open('f'); t("changed 10",r.read); A(b'\nb'); t("changed 10",r.read)
W(b'abc',"f"); r=open('f','rb'); r.readline(0); W(b'XYZ',"f"); t("changed 11",r.read)
W(b'abc',"f"); r=open('f','rb'); r.read1(1); A(b'def'); t("changed read1",lambda:r.read1(5)); t("changed rest",r.read)
class Two:
    def __index__(s): return 2
r=open('f','rb'); t("changed idx",lambda:r.readline(Two())); t("changed peek",lambda:r.peek(3)); b=bytearray(3); t("changed into1",lambda:(r.readinto1(b),b)); t("changed tell",r.tell)
# (a method bound before the file changed, called after the object reads on; what the program has set on the object stays)
CALLS = {"readline": ((), (0,), (2,)), "read": ((), (2,)), "readlines": ((), (1,)), "tell": ((),), "seek": ((0,), (0, 2)),
    "close": ((),), "readable": ((),), "writable": ((),), "seekable": ((),), "isatty": ((),), "flush": ((),),
    "write": (("x",), (b"x",)), "writelines": (((),), (["x"],)), "truncate": ((),), "__iter__": ((),), "__enter__": ((),),
    "__exit__": ((None, None, None),), "__next__": ((),), "read1": ((), (2,)), "peek": ((),), "readinto": ((bytearray(3),),),
    "readinto1": ((bytearray(3),),), "__repr__": ((),)}
for kw in {}, {"newline": ""}, {"mode": "rb"}, {"mode": "rb", "buffering": 4}:
    for n, argss in CALLS.items():
        for a in argss:
            W(b"one\nab\r\nend", "f"); r = open("f", **kw); r.label = "log"
            if hasattr(r, n):
                m = getattr(r, n); r.read(1); A(b"two\r\nthree\nfour")
                def go():
                    r.read(3); v = m(*a); return "itself" if v is r else v
                t("bound %s %s" % (n, sorted(kw)), go); t("bound then", lambda: (r.closed, r.label, r.closed or r.read()))
            r.close()
for m, end in ("r", ""), ("rb", b""):
    W(b"one\n", "f"); r = open("f", m); i = iter(r.readline, end); next(i); A(b"two\n"); t("bound iter", lambda: list(i))
    W(b"abc", "f"); r = open("f", m); c = r.close; A(b"d"); r.read(); t("bound close", lambda: (c(), r.closed))
# (each step an expression, or bytes appended)
def steps(first, kw, *todo):
    W(first, "f"); r = open("f", **kw)
    for x in todo:
        if isinstance(x, bytes): A(x)
        else: t("steps " + x, lambda: eval(x, {"r": r}))
    r.close()
steps(b"one\ntwo\r", {}, "r.readline()", b"\nthree\n", "list(r)")
steps(b"one\ntwo\r", {}, "r.readline()", "r.read(4)", b"\nthree\n", "r.read()")
steps(b"one\ntwo\r", {"newline": ""}, "r.readline()", b"\nthree\n", "list(r)")
steps(b"\r", {}, "r.readline(0)", b"\n", "r.read()")
steps(b"abc\n", {"newline": "\r\n"}, "r.read(1)", b"def", "r.readline(10)")
for x in "r.read()", "r.read(2)", "r.readline()", "r.readline(3)", "r.readlines()":
    steps(b"abc", {}, "r.seek(5)", b"123456", x, "r.tell()")
    steps(b"abc", {}, "r.seek(5)", x, "r.tell()", b"123456", x, "r.tell()")
steps(b"abcdefgh", {"mode": "rb", "buffering": 4}, "r.read1()", b"xyz", "r.read1(2)", "r.read1()")
# (replaced twice, the second file with the first's inode, perhaps)
for m in ("r", "rb"):
    W(b"first", "f"); r = open("f", m)
    for b in (b"second", b"third, longer"): W(b, "g"); os.replace("g", "f")
    t("replaced twice", lambda: (r.read(), r.seek(0), r.read()))
W(b"a\r"*9000, "f"); r = open("f"); t("changed lines", lambda: r.readlines(2)); A(b"zz"); t("changed lines", lambda: (lambda s: (len(s), s[:4]))(r.read()))

# a file open to be read while other handles write, append to, truncate or replace it (PR #25658): each read gives what
# CPython's buffers would have by then
def some_text(R, enc, big):
    pool = {"utf-8": ["a", "b", "\n", "\r\n", "\r", "é", "€", "😀", "line "], "latin-1": ["a", "\n", "\r\n", "\r", "é", "word"], "utf-16": ["a", "\n", "\r\n", "é", "😀"], "ascii": ["a", "b", "\n", "\r\n", "\r", "xyz"]}[enc]
    n = R.choice([0, 1, 3, 10, 40]) if not big else R.choice([3000, 9000, 20000])
    if big:
        block = "".join(R.choice(pool) for _ in range(R.choice([7, 60, 997])))
        s = (block * (n // max(1, len(block)) + 1))[:n]
    else:
        s = "".join(R.choice(pool) for _ in range(n))
    b = s.encode(enc)
    if enc == "utf-8" and R.random() < .1: b = b + R.choice([b"\xc3", b"\xe2\x82", b"\xff"])
    return b
def changing(seed, out):
    R = random.Random(seed)
    name = "f%d" % seed
    big = R.random() < .2
    enc = R.choice(["utf-8", "utf-8", "ascii", "latin-1", "utf-16"])
    binary = R.random() < .45
    with open(name, "wb") as f: f.write(some_text(R, enc, big))
    buf = R.choice([-1, -1, -1, 2, 5, 16, 100, 8192])
    nl = R.choice([None, None, "", "\n", "\r", "\r\n"])
    out("open", binary, enc, buf, repr(nl), big)
    r = open(name, "rb", buffering=buf) if binary else open(name, "r", encoding=enc, newline=nl, buffering=buf)
    marks = [0]; dirty = False
    def short(v):
        if isinstance(v, (str, bytes)) and len(v) > 60: return (len(v), zlib.crc32(v if isinstance(v, bytes) else v.encode("utf-8", "surrogatepass")), v[:12], v[-12:])
        return v
    for _ in range(R.randint(3, 14)):
        n = R.choice([0, 1, 2, 3, 5, 17]) if not big or R.random() < .5 else R.choice([100, 5000, 8191, 8192, 8193, 30000])
        op = R.choice(["read", "read", "readall", "readline", "readlinen", "seek0", "seekm", "seekend", "tell", "tell", "next", "readlines", "rewrite", "append", "append", "trunc", "replace", "bin", "bin", "badseek", "same"])
        if op == 'replace' and dirty: continue
        if op in ('rewrite', 'same', 'append', 'trunc'): dirty = True
        try:
            if op == "read": v = r.read(n)
            elif op == "readall": v = r.read()
            elif op == "readline": v = r.readline()
            elif op == "readlinen": v = r.readline(n)
            elif op == "seek0": v = r.seek(0)
            elif op == "seekm":
                if binary and R.random() < .6: v = r.seek(R.choice([n, 3 * n]))
                else:
                    v = r.seek(R.choice(marks))
                    if not binary: v = None
            elif op == "seekend": v = r.seek(0, 2)
            elif op == "tell": v = r.tell(); marks.append(v); v = v if binary else None
            elif op == "next": v = next(r, None)
            elif op == "readlines": v = short("|".join(map(str, r.readlines(n or 1))))
            elif op == "rewrite":
                with open(name, "wb") as f: v = f.write(some_text(R, enc, big))
            elif op == "same":
                b = open(name, "rb").read() if os.path.exists(name) else b""
                b = bytes(b[::-1]) if enc != "utf-16" else b
                with open(name, "wb") as f: v = f.write(b)
            elif op == "append":
                b = some_text(R, enc, big and R.random() < .5)
                with open(name, "ab") as f: v = f.write(b)
            elif op == "trunc":
                if os.path.exists(name): os.truncate(name, min(n, os.path.getsize(name)))
                v = None
            elif op == "replace":
                with open(name + "n", "wb") as f: f.write(some_text(R, enc, big))
                os.replace(name + "n", name); v = None
            elif op == "bin":
                if not binary: v = r.read(n)
                else:
                    k = R.choice(["peek", "read1", "into", "into1", "cur"])
                    if k == "peek": v = r.peek(n)[:1]
                    elif k == "read1": v = r.read1(n)
                    elif k == "cur": v = r.seek(R.choice([n, -n, 0]), 1)
                    else:
                        b = bytearray(n); v = (r.readinto if k == "into" else r.readinto1)(b), short(bytes(b))
                    op = k
            else: v = r.seek(-1)
        except Exception as e: v = type(e).__name__ if isinstance(e, UnicodeError) else (type(e).__name__, str(e)[:90])
        out(op, n, short(v))
    r.close()
    for f in (name, name + "n"):
        if os.path.exists(f): os.remove(f)


GENERATORS = {f.__name__: f for f in (positions, modes, codecs_, handles, changing)}
# (sessions that end in a state where a position is an opaque number and CPython's C decoder and its own Lib/_pyio.py
# give different ones: design/python-deviations.md)
SKIP = {"modes": (101, 257)}
if sys.argv[1:2] == ["fuzz"]:
    GENERATORS[sys.argv[2]](int(sys.argv[3]), print)
else:
    for name, f in GENERATORS.items():
        sums = []
        for seed in range(300):
            if seed in SKIP.get(name, ()):
                continue
            lines = []
            f(seed, lambda *a: lines.append(" ".join(map(str, a))))
            sums.append("%08x" % zlib.crc32("\n".join(lines).encode("utf-8", "backslashreplace")))
        for i in range(0, len(sums), 10):
            print(name, i, *sums[i:i + 10])
