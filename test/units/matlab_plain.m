% Plain numbers in what refuses or overloads symbolic values: drawing, comparing, transposing.  The output is the one from
% before MATLAB mode had symbolic values; the test runs it once more in a session that has used units.
function t(f), try, r = f(); show(r), catch e, disp(['ERR ' e.message]), end, end
function show(r), fprintf('%s: ', class(r)), disp(r), end
kinds = {[3 1 2; 6 5 4], logical([1 0 1; 0 1 1]), int8([3 1 2; 6 5 4]), uint8([3 1 2; 6 5 4]), int64([3 1 2; 6 5 4]), single([3 1 2; 6 5 4])/4, 7, true, int16(-7), [NaN 1; Inf 2], [], sparse([1 0; 0 2]), [1+2i 3; 4 5-1i], 'ab', {1 2}, "s"};
for k = 1:numel(kinds)
    A = kinds{k}; fprintf('--- %d %s\n', k, class(A))
    for f = {@plot, @surf, @mesh, @pcolor, @image, @imagesc, @bar, @stem3, @stem, @contour, @area}
        close all
        try
            h = f{1}(A); h = h(1); g = {};
            for p = {'XData', 'YData', 'ZData', 'CData'}
                try, v = h.(p{1}); if isnumeric(v) || islogical(v), g{end+1} = sprintf('%s %s [%s]', p{1}, class(v), sprintf(' %g', double(v(:)))); end, catch, end
            end
            fprintf('%s: %s\n', func2str(f{1}), strjoin(g, ', '))
        catch e, fprintf('%s: ERR %s\n', func2str(f{1}), e.message)
        end
    end
    t(@() A'), t(@() A.'), t(@() pagectranspose(A)), t(@() pagetranspose(A)), t(@() conj(A)), t(@() real(A)), t(@() imag(A)), t(@() abs(A)), t(@() sum(A)), t(@() sum(A, 2)), t(@() prod(A))
    t(@() A == A), t(@() A < 3), t(@() A ~= 2), t(@() isequal(A, A)), t(@() isequal(A, A.')), t(@() ishermitian(A)), t(@() issymmetric(A)), t(@() isreal(A)), t(@() max(A)), t(@() sort(A)), t(@() single(A)), t(@() double(A)), t(@() string(A)), t(@() diff(A)), t(@() sqrt(A))
    try, if A, disp('true'), else, disp('false'), end, catch e, disp(['ERR ' e.message]), end
end
t(@() ishermitian([2 3i; -3i 4])), t(@() issymmetric([1 2; 2 1])), t(@() issymmetric([0 2; -2 0], 'skew')), t(@() ishermitian(int8([1 2; 2 1])))
t(@() sum([1 2; 3 4], 3)), t(@() sum([1 2; 3 4], 'all')), t(@() sum(1, 2, 3, 4)), t(@() abs(1, 2)), t(@() conj()), t(@() char(65, 66)), t(@() isgraphics(3)), t(@() ishandle([1 2]))
close all
plot([1 2 3], int8([1 4 9]), 'r--'); hold on; scatter([1 2], logical([0 1]), 20, [1 2]); stem3([1 2], [1 2], single([3 4])); hold off
title(12); xlabel('x'), legend('a')
disp(numel(get(gca, 'Children')))
close all
