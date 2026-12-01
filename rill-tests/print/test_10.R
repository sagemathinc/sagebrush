# The exotic zero-digit scientific-carry corner is an explicit refusal.
#-- fg-zero-positive-scientific-carry
formatC(9.999,format="fg",digits=0)
#-- fg-zero-negative-scientific-carry
formatC(-9.999,format="fg",digits=0,width=1)
#-- fg-zero-scalar-context
formatC(-9.999,format="fg",digits=0,width=5,flag="#")
#-- fg-zero-vector-context
formatC(c(9.999,-9.999),format="fg",digits=0,width=5,flag="#")
#-- fg-nonzero-scientific-neighbors
for(d in 1:4) print(formatC(c(-.9999,-9.999,-99.99,-999.9,-9999),format="fg",digits=d,width=1))
#-- fg-zero-no-scientific-carry
formatC(c(.1,-.1,1,-1,9,-9,10,-10),format="fg",digits=0,width=1)
