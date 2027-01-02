#!/bin/sh
# In place of sudo, apt, apt-get and aptitude in the container: nobody is root in here, so it says what works instead, once.
cat >&2 <<'X'
There is no root in this container, so sudo and apt-get don't work here, and no way round gives them. These need no root, install into the home folder, and stay:
  pip install NAME                                        Python packages (or python3 -m venv)
  npm install -g NAME                                     Node programs
  micromamba install -y -n base -c conda-forge NAME       most other programs and libraries: compilers, R, SageMath, databases
  micromamba run -n base COMMAND                          ...and to run one of those
The person can choose to allow sudo, with a new container: Sagebrush's page about Docker says how, and what it opens.
X
exit 1
