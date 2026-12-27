% accumarray: the output's class and size, complex data, cell indices, refused arguments.
show(accumarray([1;1], [1+1i;2]));
show(accumarray([1;1], [1+1i;2], [], @sum));
show(accumarray([1;2], [1;2], [], @(z) z(1)*1i));
show(accumarray([1;3], [5;6], [], @any));
show(accumarray([1;1], int8([100;100])));
show(accumarray([1;1], int8([100;100]), [], @max));
show(accumarray([1;2;2], [true;true;true]));
show(accumarray([1;1;3], single([1;2;3])));
show(accumarray([1;1;1], [1e16;1;-1e16]));
% the size
show(accumarray([1;2;1;3], [1;2;3;4], [4 4]));
show(accumarray([1;2;1;3], [1;2;3;4], [4 1 3]));
show(accumarray([1;2;1;3], [1;2;3;4], [4 1]));
show(accumarray([1 1;2 2;3 1], [1;2;3], [3 5]));
show(accumarray([1 1 1;2 1 2;1 1 1], [1;2;3]));
show(accumarray(zeros(0,1), zeros(0,1), [3 1]));
% indices in a cell array, one vector for each dimension
show(accumarray({[1;2;2],[1;1;2]}, [5;6;7]));
show(accumarray({[1 2 2],[1 1 2]}, [5;6;7], [2 3], @max));
% fill values
show(accumarray([1;3], [1;2], [], @max, NaN));
show(accumarray([1;3], [1;2], [], [], -1));
show(accumarray([1 1;2 2], [1;2], [2 2], @prod, 7));
% refused
refused(@() accumarray([0;1;2], [5;6;7]));
refused(@() accumarray([-1;2], 1));
refused(@() accumarray([1.5;1], 1));
refused(@() accumarray([1;2], [1;2;3]));
refused(@() accumarray([1;2;1], [1;2;3], [], @(x) [1 2]));
refused(@() accumarray([1 1;2 2;3 1], [1;2;3], [1 5]));
refused(@() accumarray([4;2], 1, [3 1]));
% groups in the data's class, their values in order; the groups' order
show(accumarray([2;1;2], int8([100;2;100]), [], @(x) x(end)));
show(accumarray([1;2;1], [1+2i;2;3]));
c = accumarray([2;1;2;2], [4;3;2;1], [], @(x) {x}); show(c{1}); show(c{2});
show(accumarray([1;3], [1;2], [], @(x) x > 0, true));
% sums in the data's order and class, with @sum as without; the parts of complex data apart
show(accumarray([1;1;1], single([1e8;1;-1e8])));
show(accumarray([1;1;1], single([1e8;1;-1e8]), [], @sum));
show(real(accumarray([1;1;1], single([1+1e8i;1i;-1e8i]))));
show(accumarray(ones(8,1), [1e16;1;-1e16;1;1;1;1;1]));
show(accumarray(ones(8,1), [1e16;1;-1e16;1;1;1;1;1], [], @sum));
show(real(accumarray([1;1], complex([1;2], [1e308;1e308]))));
show(accumarray([1;1;3], int8([100;100;1]), [], @sum));
% no groups: the classes of sum, max and min
show(accumarray(zeros(0,1), single(zeros(0,1)), [2 1], @sum));
show(accumarray(zeros(0,1), int8(zeros(0,1)), [2 1], @max));
show(accumarray(zeros(0,1), int8(zeros(0,1)), [2 1], @sum));
show(accumarray(zeros(0,2), zeros(0,1), [2 0]));
% sizes and data refused
show(accumarray([1;2], [4;6], [2;1]));
refused(@() accumarray([1;2], [4;6], [2 1;1 2]));
refused(@() accumarray([1;2], [4;6], [2 0]));
refused(@() accumarray([1;1;2;2], [1 2;3 4]));
function refused(f)
  try
    f(); fprintf('answered\n');
  catch
    fprintf('refused\n');
  end
end
