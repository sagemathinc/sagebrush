# Rill corpus: Filter()'s answers of mixed types, classes and lengths (R 4.5.3).
# Each case runs in a fresh R session; its recorded output is test_22751.out.json (run.py --regen).
#-- apply-22751-1
Filter(function(x) if(x==1) TRUE else "TRUE",1:2)
#-- apply-22751-2
Filter(function(x) if(x==1) 1 else "TRUE",1:2)
Filter(function(x) if(x==1) 1 else "1",1:2)
Filter(function(x) if(x==1) FALSE else "T",1:2)
Filter(function(x) if(x==1) 2L else "true",1:2)
#-- apply-22751-3
Filter(function(x) if(x==1) "2" else TRUE,1:2)
Filter(function(x) if(x==1) "yes" else 1.5,1:2)
Filter(function(x) list(TRUE),1:2)
#-- apply-22751-4
Filter(function(x) if(x==1) "yes" else TRUE,c(a=1,b=2))
Filter(function(x) if(x==1) NULL else "TRUE",1:2)
Filter(function(x) if(x==1) character(0) else 1,1:2)
Filter(function(x) if(x==1) 1i else TRUE,1:2)
#-- apply-22751-5
Filter(function(x) factor("a"),1:2)
#-- apply-22751-6
Filter(function(x) as.Date(1),1:2)
Filter(function(x) if(x==1) list(TRUE,FALSE) else "TRUE",1:2)
#-- apply-22751-7
Filter(function(x) list(1:2),1:2)
#-- apply-22751-8
Filter(function(x) if(x==1) NA_character_ else 0,list(1,2))
Filter(function(x) if(x==1) 0i else "TRUE",list(1,2))
#-- apply-22751-9
Filter(function(x) quote(a),1:2)
#-- apply-22751-10
Filter(function(x) list(),1:2)
Filter(function(x) if (x==1) factor("a") else "TRUE",1:2)
#-- apply-22751-11
Filter(function(x) if(x==1) factor("a") else 0L,1:2)
Filter(function(x) if(x==1) factor("a") else as.Date(0),1:2)
#-- apply-22751-12
Filter(function(x) if(x==1) NULL else factor("TRUE"),1:2)
Filter(function(x) factor(c("TRUE","FALSE")[x]),1:2)
Filter(function(x) if(x==1) factor("TRUE") else 0,1:2)
#-- apply-22751-13
Filter(function(x) if(x==1) c(a=1i) else matrix(TRUE),list(a=1,b=2))
Filter(function(x) list(a=TRUE,list(FALSE,"T")),1:3)
Filter(function(x) sum,1:2)
#-- apply-22751-14
Filter(function(x) NULL,1:2)
Filter(function(x) list(NULL),c(a=1))
Filter(function(x) x,c(TRUE,NA,FALSE))
Filter(function(x) "yes",list(1))
#-- apply-22751-15
Filter(function(x) y~x,1:2)
#-- apply-22751-16
Filter(nchar,c("a","","b"))
Filter(length,list(1,NULL,2:3))
Filter(function(x) ordered("T"),1:2)
