#-- callback-in-dplyr-h20
library(dplyr, warn.conflicts = FALSE)
v1<-5;data.frame(a=1:2) %>% mutate(z=sapply("v1",get))
#-- callback-in-dplyr-h21
library(dplyr, warn.conflicts = FALSE)
a<-5;data.frame(a=1:2) %>% mutate(z=sapply("a",get))
#-- callback-in-dplyr-h22
library(dplyr, warn.conflicts = FALSE)
v1<-5;f<-function(){v1<-6;"v1" %>% (get)};f()
#-- callback-in-dplyr-h23
library(dplyr, warn.conflicts = FALSE)
v1<-5;f<-function(){v1<-6;"v1" %>% get};f()
#-- callback-in-dplyr-h24
library(dplyr, warn.conflicts = FALSE)
v1<-5;f<-function(){v1<-6;"v1" %>% sapply(get)};f()
