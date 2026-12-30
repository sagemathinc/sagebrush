# MATLAB's ode113 over its kernel (engine/algo-ode-adams-pece).  The runs' counts and last values in ode_adams_pece.expected
# are those of a second implementation of SPEC.md in 50 digits; the other rows compare with exact solutions.
import _algos, _skltree
import numpy as np
import _matlab_examples


def matlab(code):
    print(_matlab_examples.run(code).strip("\n"))


RUNS = [
    ("defaults", "@(t,y) y*cos(t)", "[0 10]", "1", "[]"),
    ("tight", "@(t,y) y*cos(t)", "[2.5 10.5]", "1", "odeset('RelTol',1e-6,'AbsTol',1e-8)"),
    ("backwards", "@(t,y) [y(2)*cos(t); -y(1)]", "[5 -2]", "[1 .5]", "odeset('RelTol',1e-5,'AbsTol',1e-7)"),
    ("vector_max", "@(t,y) [-3*(y(1)-cos(t)); y(1)-y(2)/2]", "[0 6]", "[2 .001]", "odeset('RelTol',1e-4,'AbsTol',[1e-3 1e-7])"),
    ("vector_whole", "@(t,y) [-3*(y(1)-cos(t)); y(1)-y(2)/2]", "[0 6]", "[2 .001]", "odeset('RelTol',1e-4,'AbsTol',[1e-3 1e-7],'NormControl','on')"),
    ("max_step", "@(t,y) y*cos(t)", "[0 3]", "1", "odeset('MaxStep',.15)"),
    ("first_step", "@(t,y) y*cos(t)", "[0 3]", "1", "odeset('InitialStep',1e-3)"),
    ("jump", "@(t,y) (t<1.3) - 10000*(t>=1.3) - y", "[0 2]", ".5", "odeset('AbsTol',1e-5)"),
]
matlab("\n".join(f"s = ode113({f}, {span}, {y0}, {options}); fprintf('{name} %d %d %d %s\\n', s.stats.nsteps, s.stats.nfailed, s.stats.nfevals, sprintf(' %.9g', s.y(:,end)))"
                 for name, f, span, y0, options in RUNS))

matlab(r"""
yes = @(what, x) fprintf('%s %d\n', what, x);
osc = @(t,y) [y(2); -y(1)]; o = odeset('RelTol',1e-8,'AbsTol',1e-10);
[t,y] = ode113(osc, linspace(0,10,101), [1 0], o); yes('times', isequal(t', linspace(0,10,101)) && max(abs(y(:,1)-cos(t))) < 1e-7);
[t,y] = ode113(osc, [10 7 3 0], [cos(10) -sin(10)], o); yes('backwards', isequal(t', [10 7 3 0]) && max(abs(y(:,1)-cos(t))) < 1e-7);
s = ode113(osc, [0 10], [1 0], o); x = linspace(0,10,777); [v,vp] = deval(s, x);
yes('deval', max(abs(v(1,:)-cos(x))) < 1e-7 && max(abs(vp(1,:)+sin(x))) < 1e-6 && isequal(deval(s,s.x(1)), [1;0]));
[t,y] = ode113(osc, [0 10], [1 0], o); [t3,y3] = ode113(osc, [0 10], [1 0], odeset(o,'Refine',3));
yes('refine', numel(t3) == 3*numel(t)-2 && isequal(t3(1:3:end), t) && isequal(y3(1:3:end,:), y) && max(abs(y3(:,1)-cos(t3))) < 1e-7);
ball = @(t,y) [y(2); -9.8]; e = odeset('Events', @(t,y) deal(y(1), 1, -1));
[t,y,te,ye,ie] = ode113(ball, [0 10], [10; 0], e); yes('event', abs(te-sqrt(20/9.8)) < 1e-12 && t(end) == te && abs(ye(1)) < 1e-12 && ie == 1);
w = 0; for T = (1:20)/7, [t,y,te] = ode113(@(t,y) 1, [-T T/9], 0, odeset('MaxStep',Inf,'Events', @(t,y) deal(t-T/9, 1, 0))); w = w + (isequal(te, T/9) && t(end) == te); end
yes('event at the end', w == 20);
[t,y,te] = ode113(osc, [0 10], [1 0], odeset(o,'Events', @(t,y) deal(y(1), 0, 0))); yes('events', numel(te) == 3 && max(abs(te'-pi*[.5 1.5 2.5])) < 1e-7);
[t,y] = ode113(@(t,y) 1, [0 5 10], 0, odeset('OutputFcn', @(t,y,f) ~isempty(t) && t(end) == 5)); yes('output function', isequal(t', [0 5]));
[t,y] = ode113(@(t,y) -y, single([0 1]), 1); yes('single', isa(t,'single') && isa(y,'single'));
[t,y] = ode113(@(t,y) -y, [0 1], 1, odeset('AbsTol',Inf)); yes('no tolerance', t(end) == 1);
[t,y] = ode113(@(t,y) [-2*t*y(1)^2; y(1)*y(2)], [0 5], [1 1], o); yes('not linear', max(abs(y(:,1)-1./(1+t.^2))) < 1e-7 && max(abs(y(:,2)-exp(atan(t)))) < 1e-7);
warning('off','all');
lastwarn(''); [t,y] = ode113(@(t,y) y^2, [0 2], 1); yes('pole', abs(t(end)-1) < 1e-2 && contains(lastwarn, 'step size fell below'));
lastwarn(''); [t,y] = ode113(@(t,y) NaN, [0 1], 1); yes('no slope', isequal([t y], [0 1]) && contains(lastwarn, 'step size fell below'));
warning('on','all');
c = {@() ode113(@(t,y) -y, [0 1]), @() ode113(@(t,y) -y, [0 0], 1), @() ode113(@(t,y) -y, [0 1 .5], 1), @() ode113(@(t,y) [y;y], [0 1], 1), ...
     @() ode113(@(t,y) [1 2], [0 1], [1 2]), @() ode113(@(t,y) 1i, [0 1], 1), @() ode113(@(t,y) -y, [0 1], []), @() ode113(@(t,y) 1, [-1e308 1e308], 0), ...
     @() ode113(@(t,y) -y, [0 1], 1, odeset('NonNegative',1)), @() ode113(@(t,y) -y, [0 1], 1, odeset('MinStep',.1)), @() ode113(@(t,y) error('my:id','mine'), [0 1], 1)};
for k = 1:numel(c), try, r = c{k}(); catch q, fprintf('%s|%s\n', q.identifier, q.message); end, end
""")

# what a call says it needs is enough: under the smallest bound that admits it, it is never refused after it has begun
late = 0
for i, n in enumerate((1, 2, 7, 50, 300, 1000, 2000, 3000, 5000, 7000)):
    begun, pieces, w = [0], i % 3 != 2, np.linspace(0.5, 3, n)
    numbers = (0.0, 1.0, (1e-9, 1e-3)[i % 2], 0, np.nan, np.nan, pieces)

    def f(X):
        begun[0] += 1
        return np.cos(w * X[0, 0])

    def step(X):
        begun[0] += 1
        return np.array([-np.inf if pieces else np.inf])

    lo, hi = 1 << 16, 1 << 27
    try:
        while hi - lo > 4096:
            _skltree._test_bound((lo + hi) // 2)
            try:
                _algos.room("ode", "adams_pece", (n, n), numbers)
                hi = (lo + hi) // 2
            except MemoryError:
                lo = (lo + hi) // 2
        _skltree._test_bound(hi)
        try:
            assert _algos.call("ode", "adams_pece", (np.ones(n), np.full(n, 1e-9)), numbers, (f, step))[0][0] == 0
        except MemoryError:
            assert begun[0] > 0, n
            late += 1
    finally:
        _skltree._test_bound(None)
print("refused after the start:", late)
