"""dates: its names (parts/dates/joined.py has their signatures)."""
from .. import add


def load():
    from ..dates import joined
    return joined


add("dates", load, "as.Date as.difftime cut.Date difftime format.Date julian months quarters round.Date seq.Date strftime trunc.Date units "
    "units<- weekdays",
    methods="!.Date !=.Date %%.Date %/%.Date &.Date *.Date +.Date -.Date /.Date <.Date <=.Date ==.Date >.Date "
            ">=.Date [.Date [<-.Date [[.Date [[<-.Date ^.Date abs.Date acos.Date all.Date any.Date as.character.Date "
            "as.list.Date asin.Date atan.Date c.Date ceiling.Date cos.Date cosh.Date cummax.Date cummin.Date "
            "cumprod.Date cumsum.Date cut.Date diff.Date exp.Date expm1.Date floor.Date format.Date gamma.Date "
            "is.numeric.Date lgamma.Date log.Date log10.Date log1p.Date log2.Date max.Date mean.Date min.Date "
            "print.Date prod.Date range.Date rev.Date round.Date seq.Date sign.Date signif.Date sin.Date sinh.Date "
            "sort.Date sqrt.Date sum.Date summary.Date tan.Date tanh.Date trunc.Date |.Date !.difftime !=.difftime "
            "%%.difftime %/%.difftime &.difftime *.difftime +.difftime -.difftime /.difftime <.difftime <=.difftime "
            "==.difftime >.difftime >=.difftime [.difftime [<-.difftime [[.difftime [[<-.difftime ^.difftime "
            "abs.difftime acos.difftime all.difftime any.difftime as.double.difftime as.list.difftime "
            "as.numeric.difftime asin.difftime atan.difftime c.difftime ceiling.difftime cos.difftime cosh.difftime "
            "cummax.difftime cummin.difftime cumprod.difftime cumsum.difftime diff.difftime exp.difftime "
            "expm1.difftime floor.difftime format.difftime gamma.difftime is.numeric.difftime lgamma.difftime "
            "log.difftime log10.difftime log1p.difftime log2.difftime max.difftime mean.difftime min.difftime "
            "print.difftime prod.difftime range.difftime rev.difftime round.difftime sign.difftime signif.difftime "
            "sin.difftime sinh.difftime sort.difftime sqrt.difftime sum.difftime summary.difftime tan.difftime "
            "tanh.difftime trunc.difftime |.difftime")
