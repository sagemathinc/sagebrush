# Strings whose replacement fields reuse the quotes around them (PEP 701): the text in them is never preparsed, the
# numbers in the fields are Sage's.
x = 5; y = 2; d = {"k1.5": 3, "a:b": 1/2}
print(f"{f"{x}"} {1j}")
print(f'''{f"{ ":" + str(type(1.5) is float) }":=>8}''')
print(f"{"a:b"+str(1.5r)}")
print(f"{f"literal 1.5 {2.5}"}")
print(f"{dict(k=y)["k"] + 0r}")
print(f"{d["k1.5"]} 1.5 [1..3] {d["a:b"]} {2/3} {2^10}")
print(f"{"1.5"} 2.5 {3.5}", "1.5", f"{f"{f"{1.5}"}"} 2.5")
print(f"{"[1..3]"} {[1..3]} R.0 {"^"} {2^3}")
print(f'{f'{1.5}'} {"'"} 1.5', f"""{f"""{1.5}"""} 1.5""")
print(f"{"x":{"*>"}{"1"}{2r}} 2.5r", f"{x!r:{"*"}>{5r}} {{1.5r}}")
print(f"{"\""} 1.5 {"\\"}", rf"\d{"1.5"}\1.5", F"{1.5r}" + fR"{2.5r}\n")
print(f"{
    1/2 + 1.5r
} 1.5")
print(f"{[f"{i}: {i^2}" for i in [1..3]]}", f"{(lambda t: f"<{t/2}>")(3)}")
print(f"{(z := 7)} {z/2}", f"{1 != 2.5}", f"{ {1.5: "1.5"}[1.5] }")
print(b"1.5r", rb"\1.5", u"1.5", """a "1.5" [1..2]""", '\'1.5')
