// A statement's ; left off at a line's end: Magma's bad syntax at the next line's token (Handbook H1E19), and at the end of the input
x := 12
34;
x;
y := 5
+ 1;
y;
print 3
4;
x := 12\
34;
x;
x