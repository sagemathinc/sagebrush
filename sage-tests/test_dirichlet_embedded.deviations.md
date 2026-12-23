# test_dirichlet_embedded: recorded deviations from Sage 10.10

Every line of test_dirichlet_embedded.out is Sage 10.10's output. The inputs below are not in that file.

- `NumberField(f, name, embedding=z)` keeps only that an embedding was given, not z. So characters of order 3 and more over it are not equal to those over cyclotomic fields (they are not on master either), and two embeddings of one field give one field. Neither the field's text nor its arithmetic shows the embedding.
