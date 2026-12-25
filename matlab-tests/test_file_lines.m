% feof after the last line, fwrite's byte order without a skip, fullfile's rules, years before 1, NaN durations.
% (By the pages; Octave keeps fullfile's inner "." and has no datetime.)
T = tempname;
put(T, 'a\nb\n'); show(count(T));
put(T, 'a\nb'); show(count(T));
put(T, ''); show(count(T));
put(T, 'ab\nc\n');
f = fopen(T);
fgets(f, 2); show(feof(f)); fgets(f, 9); show(feof(f)); fgets(f, 1); show(feof(f)); fgets(f, 5); show(feof(f));
show(ftell(f)); show(fgetl(f));
frewind(f); show(feof(f)); show(fgetl(f));
fclose(f);
f = fopen(T, 'w'); fwrite(f, [1 2 3], 'uint32', 'b'); fclose(f); show(bytes(T));
f = fopen(T, 'w'); fwrite(f, [1 2], 'uint16', 'ieee-be'); fclose(f); show(bytes(T));
f = fopen(T, 'w'); fwrite(f, [1 2], 'uint16', 1, 'ieee-be'); fclose(f); show(bytes(T));
f = fopen(T, 'w'); fwrite(f, [1 2], 'uint16', 1); fclose(f); show(bytes(T));
delete(T);
show(fullfile('a', '.', 'b'));
show(fullfile('//a', 'b'));
show(fullfile('/', 'a'));
show(fullfile('a', '/', 'b//c', 'd/'));
show(fullfile('a', '..', 'b', '.'));
show(fullfile('a', '/'));
show(char(datetime(0, 1, 1), 'yyyy uuuu'));
show(char(datetime(-5, 1, 1), 'yyyy uuuu yy'));
show(char(datetime(2024, 1, 1), 'yyyy uuuu yy y'));
show(char(seconds(NaN)));
show(char(hours(-Inf)));
show(char(duration(0, 0, NaN)));
% strings in give a string; "." after the root; the years before 1 read back
show(class(fullfile("a", 'b'))); show(fullfile('/', '.', 'a')); show(fullfile('.', 'a', '.'));
d = datetime(-3, 1, 1, 'Format', 'yyyy-MM-dd'); show(year(datetime(char(d), 'InputFormat', 'yyyy-MM-dd'))); show(d == '-0004-01-01');
% a limit that takes exactly the last characters: feof is true, as after any read that reaches the end
put(T, 'ab'); f = fopen(T); show(fgets(f, 2)); show(feof(f)); show(fgets(f, 2)); fclose(f);
put(T, 'abc'); f = fopen(T); show(fgets(f, 2)); show(feof(f)); show(fgets(f, 1)); show(feof(f)); fclose(f);
put(T, 'ab\n'); f = fopen(T); fgets(f, 2); show(feof(f)); fgets(f, 1); show(feof(f)); fclose(f); delete(T);
show(fullfile('///a', 'b')); show(fullfile('//', 'a'));
% years before 1 read back in every format that writes them, alone and in a comparison
d = datetime([-10 -1 0 1 1999], 1, 2);
for F = {'y-MM-dd', 'yyyy-MM-dd', 'yyyyMMdd', 'uuuuMMdd', 'uuuu-MM-dd', 'uu-MM-dd', 'dd-MMM-yyyy', 'MMddyyyy'}
  d.Format = F{1}; show(year(datetime(cellstr(d), 'InputFormat', F{1}, 'PivotYear', 1950)));
end
for F = {'yyyy-MM-dd', 'uuuu-MM-dd', 'dd-MMM-yyyy', 'yyyyMMdd', 'uuuuMMdd'}
  d.Format = F{1}; c = cellstr(d); show([d == c{1}; d == c{2}; d == c{3}; d == c{5}]);
end
d = datetime([-1 0 1], 1, 2, 'Format', 'uuuu-MM-dd'); show(d == '-0001-01-02');
d.Format = 'dd-MMM-uuuu'; show(d == '-0001-01-02'); show(d == '0000-01-02'); show(d == '-0001-01-02 00:00:00');
d = datetime(-9999, 1, 2, 'Format', 'yyyy-MM-dd'); show(d == char(d));
show(year(datetime({'49-01-02', '50-01-02', '-49-01-02', '-5-01-02'}, 'InputFormat', 'y-MM-dd', 'PivotYear', 1950)));
try
  datetime('-49-01-02', 'InputFormat', 'yy-MM-dd'); show('answered');
catch
  show('refused');
end
function put(T, s)
  f = fopen(T, 'w'); fprintf(f, s); fclose(f);
end
function n = count(T)
  f = fopen(T); n = 0;
  while ~feof(f), l = fgetl(f); n = n + 1; end
  fclose(f);
end
function b = bytes(T)
  f = fopen(T); b = fread(f)'; fclose(f);
end
