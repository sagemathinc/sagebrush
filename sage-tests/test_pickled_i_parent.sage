# A pickled I keeps its parent (Sage 10.10): the Gaussian field's, or SR's.
import pickle
for z in (I/5, sqrt(-1)/5):
    print(Sequence([1.0, pickle.loads(pickle.dumps(z))]).universe())
