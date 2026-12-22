// Documents shared by the agent-tool unit checks and real browser wiring smoke.
export const TALK = String.raw`\documentclass[aspectratio=169]{beamer}
\title{Tools}
\author{An Agent}
\begin{document}
\frame{\titlepage}
\begin{frame}{A picture}
\includegraphics[width=0.5\textwidth]{wave.svg}
\includegraphics{missing.png}
\end{frame}
\begin{frame}{Math}
$\displaystyle \int_0^1 x^2\,dx = \frac{1}{3}$ and \mystery.
\end{frame}
\begin{frame}{Too much}
\begin{itemize}
\item a \item b \item c \item d \item e \item f \item g \item h \item i \item j \item k \item l \item m \item n
\end{itemize}
\end{frame}
\end{document}
`;

export const OV = String.raw`\documentclass[aspectratio=169]{beamer}
\begin{document}
\begin{frame}{Step by step}
\begin{itemize}[<+->]
\item First, the question.
\item Then, an idea.
\end{itemize}
\only<3>{Only on three.}
\end{frame}
\begin{frame}{Second}
Plain.
\end{frame}
\end{document}
`;

export const SAGE = String.raw`\documentclass{beamer}
\begin{document}
\begin{frame}{Computed}
\begin{sagesilent}
f(x) = x^3 - 2*x
\end{sagesilent}
$f'(x) = \sage{diff(f(x), x)}$

\sageplot[width=0.5\textwidth]{plot(f, (x, -2, 2), color='red', thickness=6)}
\end{frame}
\end{document}
`;

export const BIG = String.raw`\documentclass{beamer}
\begin{document}
\begin{frame}{One}
First.
\end{frame}
\begin{frame}{Big plot}
\sageplot{list_plot([(k, sin(k/50.0)) for k in range(10000)], plotjoined=True)}
\end{frame}
\begin{frame}{Long}
${"many words ".repeat(14000)}
\end{frame}
\end{document}
`;
