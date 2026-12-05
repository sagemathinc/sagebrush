"""Failure-injection tests for recorder preservation, with no Magma dependency."""
import hashlib,json,pathlib,shutil,subprocess,sys,tempfile,unittest

HERE=pathlib.Path(__file__).parent
class Preservation(unittest.TestCase):
 def test_rejected_recordings_are_read_only(self):
  # This private parent is created here; only its own TemporaryDirectory is removed.
  with tempfile.TemporaryDirectory(prefix='magma-record-test-',dir=HERE) as root:
   root=pathlib.Path(root)
   for mode in ['version','version-stderr','version-exit','runtime-exit','stderr','missing','duplicate','unframed','error','reordered','success']:
    with self.subTest(mode=mode):
     work=root/mode;work.mkdir()
     for name in ['record.py','cases.json','fixture.json','oracle-input.m','oracle-stdout.txt','oracle-stderr.txt']:
      shutil.copyfile(HERE/name,work/name)
     original=(work/'oracle-stdout.txt').read_text()
     cases=json.loads((work/'cases.json').read_text())
     fake=work/'fake-magma'
     fake.write_text('#!'+sys.executable+'\n'+
      'import sys\nsrc=sys.stdin.read()\nmode='+repr(mode)+'\noriginal='+repr(original)+'\n'+
      'if "GetVersion();" in src:\n'+
      ' if mode=="version-exit":sys.exit(7)\n'+
      ' if mode=="version-stderr":sys.stderr.write("bad version\\n")\n'+
      ' print("9 9 9" if mode=="version" else "2 18 5")\n'+
      'else:\n'+
      ' if mode=="runtime-exit":sys.exit(8)\n'+
      ' if mode=="stderr":sys.stderr.write("bad runtime\\n")\n'+
      ' if mode=="missing":original=""\n'+
      ' if mode=="duplicate":original=original+original\n'+
      ' if mode=="unframed":original="unexpected\\n"+original\n'+
      ' if mode=="error":original=original.replace("__CONF_END__","Runtime error\\n__CONF_END__",1)\n'+
      ' if mode=="reordered":\n'+
      '  blocks=original.split("__CONF_BEGIN__ ")[1:]\n'+
      '  original="".join("__CONF_BEGIN__ "+b for b in reversed(blocks))\n'+
      ' sys.stdout.write(original)\n')
     fake.chmod(0o700)
     def hashes():
      return {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in work.iterdir() if p.is_file()}
     before=hashes()
     run=subprocess.run([sys.executable,str(work/'record.py'),'--magma',str(fake)],capture_output=True,text=True,timeout=30)
     if mode=='success':
      self.assertEqual(run.returncode,0,run.stderr)
      fixture=json.loads((work/'fixture.json').read_text())
      self.assertEqual(len(fixture['cases']),len(cases))
      self.assertEqual(fixture['oracle']['stdout_sha256'],before['oracle-stdout.txt'])
     else:
      self.assertNotEqual(run.returncode,0)
      self.assertEqual(hashes(),before,'rejected recording changed prior artifacts')
     self.assertEqual(sorted(p.name for p in work.iterdir()),sorted(before),'staging directory leaked')
if __name__=='__main__':unittest.main()
