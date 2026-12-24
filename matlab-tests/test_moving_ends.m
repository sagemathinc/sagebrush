% movmax and movmin leave NaN out by default and fill the missing ends with -Inf and Inf (their pages);
% quantiles beside an infinite value; cummax and cummin of logical values; dimensions refused.
% (By the pages, where Octave has no 'includenan' or answers NaN.)
x = [4 NaN 6 1];
show(movmax(x, 2));
show(movmin(x, 2));
show(movmax(x, 2, 'includenan'));
show(movmin(x, 2, 'includemissing'));
show(movmax([NaN NaN 6 1], 2, 'omitmissing'));
show(movmean(x, 2));
show(movmax([4 8 6], 3, 'Endpoints', 'fill'));
show(movmin([4 8 6], 3, 'Endpoints', 'fill'));
show(movmax([4 8 6], 3, 'Endpoints', 7));
show(movmean([4 8 6], 3, 'Endpoints', 'fill'));
show(quantile([-Inf 1 2 3], 0));
show(quantile([1 2 Inf Inf], 1));
show(quantile([1 2 Inf Inf], [0.1 0.9]));
show(prctile([1 Inf 3 -Inf 2], [0 10 50 90 100]));
show(cummax([true false]));
show(cummin([true false; false true], 2));
show(accumarray([1;2], [5;6], [], @(x) 'a'));
c = accumarray([1;3], [1;2], [], @(x) {x}, {9});
show(c{2});
show(rmmissing([1 NaN; 3 4], 2));
refused(@() rmmissing([1 NaN], 3));
refused(@() trapz([1 2 3], 1:3, 0));
refused(@() cumtrapz([1 2 3], 1:3, -1));
refused(@() accumarray([2;5], 1, [1 5]));
% accumarray: a fill value of another class than the results' is refused
try, accumarray([1;3], [1;2], [], @(x) x > 0, 5), fprintf('answered\n'); catch, fprintf('refused\n'); end
refused(@() accumarray([1;3], [1;0], [], @any, uint8(1)));
refused(@() accumarray([1;3], int8([1;2]), [], @max, -1));
show(accumarray([1;3], int8([1;2]), [], @max, int8(-1)));
show(accumarray([1;3], [1;0], [], @any, 0));
show(quantile([-Inf 1 2 3], 0.25));
function refused(f)
  try
    f(); fprintf('answered\n');
  catch
    fprintf('refused\n');
  end
end
