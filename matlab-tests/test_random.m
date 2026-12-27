% MATLAB's random numbers: rand after rng default, rng(0), rng(42) and rng(1), each value to 17 digits (num, below).
% (randn, randi and randperm have Sagebrush's own numbers for a seed: test/matlab-random-methods.test.ts)
fprintf('%s\n', seeded('default', @() nums('rand(1,5)', rand(1, 5))));
fprintf('%s\n', seeded(0, @() nums('rand(1,10)', rand(1, 10))));
fprintf('%s\n', seeded(0, @() num(rand(1, 2000))));
fprintf('%s\n', seeded(42, @() nums('rand(3,4)', rand(3, 4))));
fprintf('%s\n', seeded(1, @() nums('rand', rand)));
fprintf('%s\n', seeded(0, @() nums('rand(1,4,single)', rand(1, 4, 'single'))));
fprintf('%s\n', seeded(0, @() nums('rand(1,20) < 0.3', rand(1, 20) < 0.3)));

function s = num(x)
% a value exactly: class, size, then its elements in column-major order
% (doubles and singles to 17 significant digits; integers exactly; complex
% as real and imaginary parts)
sz = sprintf('%dx', size(x));
s = sprintf('%s %s\n', class(x), sz(1:end-1));
if isempty(x)
    return;
end
if isinteger(x)
    s = [s, sprintf('%d ', x(:)), newline];
elseif islogical(x) || ischar(x)
    s = [s, sprintf('%d ', double(x(:))), newline];
elseif isreal(x)
    s = [s, sprintf('%.17g ', double(x(:))), newline];
else
    s = [s, 're ', sprintf('%.17g ', double(real(x(:)))), newline, 'im ', sprintf('%.17g ', double(imag(x(:)))), newline];
end
end


function s = nums(varargin)
% several named values: nums('a', a, 'b', b, ...)
s = '';
for k = 1:2:numel(varargin)
    s = [s, '-- ', varargin{k}, newline, num(varargin{k + 1})]; %#ok<AGROW>
end
end


function s = seeded(seed, f)
if ischar(seed)
    rng(seed);
else
    rng(seed, 'twister');
end
s = f();
end
