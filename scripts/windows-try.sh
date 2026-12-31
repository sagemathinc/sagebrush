# Each way of starting Sagebrush on Windows, tried: windows-try.sh NAME COMMAND...
name=$1; shift
echo "== $name: $*"
printf 'print(1+1)\nx = 5\nx**3\n' > lines.txt
t() { local what=$1; shift; echo "-- $what"; timeout 120 "$@" 2>&1 | tr -d '\r' | tail -12 | cut -c1-400; echo "   (exit ${PIPESTATUS[0]})"; }
t version "$@" --version
t python "$@" -c "import fractions, sys; print(fractions.Fraction(1, 3), sys.platform)"
t engine "$@" -c "import sagebrush; print(sagebrush.engine_info())"
t factor "$@" --sage -c "print(factor(920834082)); print(factor(2^128+1))"
t matrix "$@" --sage -c "print(random_matrix(ZZ,60).det().parent()); R.<x,y,z>=QQ[]; print(ideal(x^2+y*z-1,y^2-x*z,z^2-x*y-2).groebner_basis())"
t numpy "$@" -c "import numpy as np; print(np.linalg.solve(np.eye(3)*2, np.arange(3.0)))"
t file bash -c 'printf "import os\nprint(os.getcwd() != str())\n" > prog.py; "$@" prog.py' _ "$@"
echo "-- lines on stdin"; timeout 120 "$@" < lines.txt 2>&1 | tr -d '\r' | tail -5; echo "   (exit ${PIPESTATUS[0]})"
t memory "$@" --sage -c "import time; a=time.time(); print(len(str(factorial(200000)))); print(len(divisors(factorial(30))))"
if [ "$name" = program ]; then echo "-- the kept engine"; node scripts/windows-kept.mjs "$1"; kept=$?; echo "   (exit $kept)"; exit $kept; fi
