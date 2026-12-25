# zlib.decompressobj against CPython (note-zlib-decompressobj r3.1): streams CPython made from synthetic data,
# read with max_length stops (CPython's unconsumed_tail loop), in pieces, with trailing data, corrupt and truncated.
import base64, hashlib, zlib
STREAMS = {
    'zlib6': 'eJztm4/33/N1x4UtQVnVqYpUnaVVTZqaxZljoYykfnQ9iRoW8/v+Tq2kWpZEJm0QojrL0NAcO0PadeuEnVbjRw6qSVBKhZAImZEgqfhR0pSmYo/r39jnnvP5ns/383m/X697n/d5n/e+z3l9ZkVqna8leWBlxauqYtP5tzZLWeyr5vqPklbHZ5TN1cx8xMV8H7WqsDTdWzVLo0T20XR7XDLsNAmpV4zP5lZ5nqNu+RMVqY9muo9yCX9G+XBSuVmWmF1hqf41dde9uE6H40a+4yUxsVj8PhySUeFqs/HFJ2a53lpR8WWu9TfLxHdJF98t0mNX1gzcyHrZ3eMJ14wFKmFTLbS2sIj8m4rLZufeVUSaIyQy1xvery5spYTmpkjJR5M77iPw4mLTh4jKjlYw2eDcNtsj8pe4plsBzSZGaMx1C3/Co2pyZPgtrl4rrTKnFX8ux12ZRVj1tqjqnkSu04z7ti82OsBE49Hw1CeMtwd6iH03wHOaRMhQLbVHIip/wyVyG0nQwzTVvigm8Zhp6ArHDzfA2UAwNaNj24orvh/Q6UIQiW1uqsPIibwp6XkwMctokppXR5i+zq31pyTP55CWeoeM5S7k1xd4ZpxZZn4iC+cWIXE3kjFZ6iJ5SSdxz4qsNwRMLsJJGUmAcQMYyg6k3IfjmHyb3ew8UmnDk6hfJCmxxtl3PE7naFKb60MtNhngX0h8+TZv/DVck9MNr44u8vaW4f3cwPEr8CWuBkgoAhe3q3C5khBiJ7glh7MUkGXIEYTKlgAxgYttBnSWL4R5bTIAfC3Z98lm+9ta7ueWuU8n0rxb4N5XnAUnwkZ5Hnb6oUAcsxuct3knzxOLjMwyXU096D/Bhdysnvb7psAvgCqHsbyegmeyW1FDX4eYuStps12EovsaxSOLjLLYmRqpB3lTL/OSPRvYMQTuw4pEvce9skvhx2mQM3bky9jeSMgPgTiOBSpbTmZjiIbIA8VSpztJ3wr95AG4nzsIJF+OA76fqelzcMjuZqP6alftxfDU5glc3kmphe2KQt8ZKunryW4Pa4q8CldrJjfEz0mFLsCfOAVE5HgUJK7jpU/xbY4DA3kQStYSgIz5oCR/QVn6s11Hf+metYTlbDFe+TFCgtYk7FxbabaJ9WwuUfoBrFendrw/7zJ4hstyNnv7lzv76wCHpSplLayT62CY3gOQembr1Z8Udfko2dYLQcQeEfG6mfrwSWyhQwP37yAfug4ZyYNakT5MpD6SoOV/kBc5kyKz9ykhX5pUwJlcZlNapXaA9jKiw/8NO+YtAteGITxYVr6At3mMAv4dCSfnC38PpSgU1UudhVzZN/BeHyEx8t+UUF7BRnlBk3VvAoppsE6X8SZWUQU2Ey3JSymNWpMRfh25083Il94Oe2QcAfpUQ+tOYLNYCHT6IThtz0EI/xQQyCKlCA9DkBBVUv1jlM9e4y5wAaxPtYLvHFxzJGVkB3BX3cHK+bvktgnErHOFiycRbg0DljyOKrXzIFh+JkDyUhDJS6gbIcken0f4dSZUq7ssikIDji/1v3eg1HpVS9/2QkYfRe/sAfaWMxAkEKQah3RpvAVp8gtQKPYHnHqhvTqW0vV92skV4JWfJb92LUUblwFsTOdlJ2dznihjNXpiH2aP+mGz8w8UmBzYVXZku7M73up5Tos4F2xsZhfE3ypXf8esYnQr3MZWzze6Ba7unnef8e00yFp7wWyDQ6pfAmFfAZr2K6gXWwhNfqSduNbxx8hvIoxS00E3J6MOcjVqaGMoUP0IteQ3wKuY3H3vJepD/4X2a2vxJ4ej/r4KTO1JlNrm8Hld3dr+eBf7+cSh93OdH9nieyqbyeMkwS9CS+iTKONSKFB0EmlQJV+Dkr4H98srQB/r6DBxM+TXvYlAP44C22e6nfyhGglqJH9Pufhe+G0HI6l5GEGi8vSTKcU1k7Syu67nhm53syhV2QZZ81JopVNJcs1tVVnKyyZSBTKP2/TrBB7P9GxxApWrXyFvvgHv/dBgu4UUmKzsi09CzfLfoUvsBKZ2LtodLxOLzW9h3A2a5DWoWV5OFVBlJP2PkV05g4Yj61jYboczshliyqJuvVMo7FggyM1/8soReG9H9L4XsGPcxsU5BE7H5A59NqVqJ5Do+haFE6eCg9/VinQT9ZXn0Z1jMcSRNS1L6JjzGfPGd1ElOQvl889C03wOFtZ6ciKXkTI5nJ4ij8ILPw76+F93Wf0XE0V8smXzSFLJDlp1mEG286l6eYUK0smtyhfzjX6SzNr+xKInc0Usg45+DJmQe63HG6Cq3dDOvLfj2JFP6nAKwcfC1dqX5fygrqNTWr1/ioDUUyi9j4VguQXv5eVO4yackh/ZB8MTBFnR88HRqHXsDCQwks3Hs5l8E4BsFvvQEYFoWRO4u7O9BdHtLArPv0/7sHvBuXYnsjoKyvvrTcYl1Jd/EXT9iSSGc+lndTmu5DKARUZoPrcFAc/CR52KHNp8KBDbinwvQVnkt7QjGYpkN801Pg6FDJ2suqrnnMU9TByCksZQ8C8gTvuHptn5rVz/AR3zevb239Lec33PayfRVv1vQM0PY4uYQvTdK9znt7KOgPe6gNEgJhBqrG3qjWAjeZp5126gVLULlBDI6iHsEWN7NhuD3mnTVm6kafg5dKf6NYn2BXTx+gEgxkUCWHvjmn2PjpA/YGSoiQ3ddjhUP4WXuoSh1Of2qDEPNcutUEqXE5XeQJRyBQWrBzMc+undFn8ChUgaVbe5nXq+97i73UD+vL6JKkRnK07DjZpNz6v1bGHwIH0oHK8LeONvkAT7GSS29a0dkEtzDCmqywhDXmzSXI9s6kss6uMhnd9CkmMbXtjoXnkFO9aiHsEWEYsuhRrxK+TBd2cUkpHO0tRCxfVN+Qchl83vSX8D3taxSLNMJ5YaRq3Kw1SP3d1pnNdBjIXsSpTpV7a0fB4FsnlkO/+MUTz2ZFaRKSxVZ8FnvayFZwZR5X1QQ27o54+H8CCuIkC5FXWwIdBA7ut5F9oi7iwlH0Jj5N3uV0OI3pfRy3SLAe/PethZhfN6CT7nPf1EMLJbzHF4gUqRxk80+lSt6FCYnZfgKAMp+nAjEOdkCGxrOykn96LzuU3O6k6ylBlLzu7In27WbaU8/MZ+rphDs8rPsYgtR5T1JgKsT8MwmjXZH0HvF7p4xWXAVDvSZ2QPQR5n9aC0EFfqFTaTa2G8fwMS5ziGT6O/KUiy/hLSWMu6v12MXHVzLRsPheJb8NI/xlLyu3ZoMTqZU+BknkikNRyEbXbzb1yP0zvSOepYarH6YS+msrrdQ8EzUFHJ/8xsYUd1Gu/vfv5H/bxwNi2g7qJ2a58O+gr+jV+SCZlDpHIjTAyywBMBSfH9GrqnYFlubNeuZ/Va1VUxjMG1FS7qe4wvMb+TNwFhtJfYu7q75CdoW3YiI4nO7D74ZqvoRqbLfOiD0RkI9LQG7KB+ZthItnQhHI+juhW9z7+1jE4U+/cz5x49MQ5BfOXTPcjNJ6nxLnoXdxK9Xkdq/RAoLmu7JM/E72745ge1Op4D/3wzX9RNPQs02e2jSJCMpWHUR9jWziDT8T6812t63h3fhTMHv3NEPx6eRN5kdtfbhQMb2MAGNrCBDWxgAxvYwAY2sIENbGADG9jABjawgQ1sYAMb2MAGNrCBDWxgAxvY/wM7qULt0j4cPsrK5B3vI4PaxwjLJQ7o81I39WHaV8PMtlOuniFuMTZKalGox8iorJvDPZ/KSNm3Iv2EEImhWeIz+tcuV/ZBzXV9bPP+9Ihf9FnT/xVLW8tndWufS/vzEM21mp67VmqebZb5LOv5+6ml2wTfji88WtwH1mZrWbzXvx6Y1cfivxofHCU3l4/18Z/HQjX/vn998XehoXt4GCtb1Fqcipf7dNscXPZhfZLotoiyCWXpt1eZVR/0+k4ftzsHh/SWPtn1bB+4f6FPjY4ULhnXp9/fCw9ZU5Wy2tlzY0rqaI/+sUtKrejjxoSfdpGC3yiQk6GGh/+arPxkn/29tn8AcRCB+4z+gcZD+G0rgy9WEZCOYl+9MzJjZZ/8HtOn6jZ7id5LAuyvXNzHAJP+ug+h3tkH4C7pI24sqvZ0nxo/gqjk4f7lxoudzAmsLj8mrzJErfL4Pic4y3Dwc+aqTyYJfc4t4xpg97lkJhbhgByBVzFJPPtXBGFL+ljZu31k/BCCrr1wXDaSGJ3Q338f5HI5SbF1TYb/A5h9NSY=',
    'zlib1': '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',
    'zlib0': 'eAEBuAtH9H5lZmJndGJnYWYyZ2ZnZetiYmFjeGJnYWf0YWdjZSRiY2RifGFmY2dRZmVnY4hiZmZmy2RhY2QeYmNnZ2VjZmNiHGJiZmdiZWdhYR5iZmRj0GFmZWNcYWVhZ+djZ2FhiGdnZGZtYmRjZrNiYWFnFGZmZGQoZGFlZNliYmRjTmdkY2NmZ2FjY4ljZmJkcGJkZGIZYmFhYhhiYmFm+GRnYWVNZ2diZb9iZ2FhKGVkYmOBYWZjZE1mZ2RirmdlZ2VQYWFiZPBnY2FkDGZkYWQQZWZkZQ1kY2Nl0GFmZmfmZGRkZdJkYmZlmmJhZWNvY2ViZ/ZkYmNhn2JhZGH0ZGFiZNdnYWdmGmFlZmbkY2ZkY9hnZ2dn1GFlYmbsZWZhZs1mZWJnv2VnY2f0ZGFjYshlYWdjRmJiY2ToZGFnZoFkZWVmzGJnYWL7YmFjY01lZWJliGRjZWTSZGVnZ1dlZmVkrGRiZGfUY2dmZndnZ2Zmh2FhYmF+ZGdhZ/NhYmJiF2dhY2J3Y2VlYgJnZWJnL2NhYmXNZWRmYtJjY2FiMmRlYWOVZWFmZXdhZWVhBmJnYmPLZWVnZvFlZGZhr2FjZGI9YmZiY0lhY2FlzmNiZWLRZGJhY2RjZ2Ri6GNmZGd5Z2FnZvtlZ2dkJmVkYmKjZmZnZf5kY2JiB2dkZmHwYWZkZjdmZGNhKWZmZmaSZWVjYu5nZGJnIGFlYWSFY2ZnZ/hhYWdmDGJiZmSaZGZmZV9nY2NkVGZkZ2b2YWdkY6BmYmRhw2RhYWaDY2NmZxdnZWZn72FkZWV9ZWVnYSFhYmJlnGZhZmEDZmRkZBhhY2RhimZkY2NxZ2FhYxhmY2Vl4mJhZWXaZGVjYkJkY2dmKWFmY2bkZWJjZexjZWZhemNkYmbzZWZhZO1lZWNhXWNlYWRGZ2FkYfJjZGZhiGVkY2GJZmRnZZJiYmJnYmVlY2YAZ2VkYYtnZGJlCWJkY2E+ZWJjZ2JjZmVhQGFmZGMYZmdnZENiYmJjeWZjZ2FEZWNkZ+xjYmZi7WZmY2bTYWdjZfNiZ2RkbmdjZGR4Y2NkZrphZ2diaWRnZGJNYmFmYd9iZGRkO2RiYWWBY2ZnZ/NkYmFh32FhY2EhZmdjYthjZ2dijWdhYmb0YmRmY/pkZWdnyWRnZmYHZmZjYlplZGFhEGdmZWdyYWZmZg1mYmNjDGFnYWZwYmZnYa1jZmZkCmRjZmfHZmZkZ+ZmZGdhF2RhYWYrZWNhZAdnZmRm/WdmZWEMZ2JhZlxlYmZlCGFhZmUCY2djY6dmYWZlSGRiZmPFY2JiZQFiZWFhxmdjZmddZGVkYvtiZGdhxmFlY2YDYWFlZsVmZWdkJmNiY2LcZWRmY7pmZGdnbGJmZGOCZGJkY5BhYmdhCWJlZmYAZ2JmZgpjZGNi7mZiZmXKYmZhYethY2Jne2RnZ2XCY2VhYppmZWFlWmRkZGFRZWZiZZdmYmVi1WRnZ2Y5Z2FiYcdjYWVnu2NkZGWWYmFhYTRmZGVk22VnY2c4ZGRmZ7tmYWFjtmFlY2RHYWJjZtpmZGJi3WdmY2PsZGRkY4hnYmFkL2ZiZWdbZ2JhZsJkZWFj2WJjZmaBZ2dlZFBjZGZh42RhYWc4ZGdmYd1nZWZhl2ZkZGK9ZmdhYl9iY2RiDmdlZWbNZ2dkYnpiYmVjy2FhZGeiY2JlZE5mY2NiBmVjZWG3ZWRhYuNmZ2RmNWZmZGQPZGNiZCFnYmZh3mZjZGFfZWdmY/9jZmRkw2ZhZ2ZfZ2RmY2hnYWNjA2dkY2EaY2VhYvFkZGJmrGFkYmUHZmRhYWFhZmdm4WJhZmZHYmdjZrdmYmJnlmFmYmI7ZWZnYhRmZmZifmVnZWNzY2RmYstlZGJhsGFnZGaJZWdmZnViZGNhHGFhZ2V3Y2NkYsRhZ2Vl12JjZWN7ZGNlZoRkY2dn2mZlZWSXZWdkYvRkYmNitGJjY2E5Z2dkZG9jY2NlU2JiZ2WjZGRkYgtjZGdj3GFmZWQjZWVmYa1iYWJiPWNlZGIZYmZkZ7JiY2Fj7WdkZGJ6YmZnYSNjZ2dlCmViYWJBZGdlYy9mZWRnt2JjY2b3ZmFiYkNkZmNiiGFkZGJOZWFiZwdjZGFmT2NnZmNxZWFhZidlY2NihGFjY2aDZ2NlYZZiYWRlPGZlY2J7ZWNmZ7ljZWdiYmJiYWZLZWNmZ7dnZWdijmFhYmECYWdiYc1lZWJjxmdnZWFeZmdlZGJlY2dhAWdmZWfyY2FlZkRnZ2ZlLWFnZGfhZGdlY0hhZmRkHmViYWLRZ2RmZipiY2RjlGJmYmWGZWZnZXhmZ2VjWGZiZWFhY2VkZdhhZWVjD2FnYmenZmVhZfxhZ2FhMmFnYWZBZ2JiYhJjY2ZicWRlZmRuZWZhY3thYWVmVmJhZ2KMY2NnZSlkZmZl6WNkY2fvYmJhY9hhZmNnv2NhZ2J3ZmFhZxlkZ2djomNiYmJLZGdjZNFmZGdjz2dlZmX2ZWdiYapiY2NkYmNlZWLOY2RmZqBmYmFneGNnZ2ZXYWNhYZJlZ2FjK2JmY2IRYmZlZJxjZmRlV2RjY2blY2RkYpFmYmdj3WZhY2YYYWJlZNdhY2Nj02ZmZ2OFYmdjZ5JhY2Fl0GFhZmV0YWdhYsFmYWNkQWFnZGNbZWViYdBjY2JkfWZiY2dhZWdhZMNkZGRnAmdlYWVkYmVhZu1mZ2ZkFWNhZWHnYWJhZeNlYmdlomVjZWIcZ2NkYhtmY2VjJ2VlZ2b8Z2FhZWZhZGdm+mJiZWQZZ2dmYzdiZ2JmPWRnY2OgZmNnZGhnZ2FhTmJnZmKuZ2VkZuhiYWNjfmRkY2H+YWdlZoRjYWNib2dlZ2eIZWRmY8NkZmNjTWdjZmGQZ2dhYnJmY2Jl2WdmZ2VTZGZhYmllZmdk6GVlYmQ7ZWJiZaNmYWdh1GdjZmFVY2djZqZjZmdlCWVnYmNuY2diZeZlYWVjlmRjZmcQYmVjZpNiZGdmh2dkYmZHYmZiZQVnY2JhXmRlZWHjZmFiY7RnZGdh9GVjY2GtZWZlZGhmZmRlmmFkZmepZGZnZhpiZ2ZjQGVlYmR1YWdhZa9nZGdmAWRhZmVXZmFkZ4FmYmJjU2FhZ2eAZWVmZVtiZWRkuWdmY2OhY2NlZnFnZWJltmVmZGHaZmJlZ2VnY2RmcWdkYWSVY2ZmYWBiZWJkKmZkZGbcYWNlZ+RjYmRhhmFhZmE+YWdjYc1iY2VkT2RnZ2RKZmFiYqtmZWJlImRkZGFBYWNkZ2ZjYmdnPWNhZmN0Z2VlYedlY2JiV2ZkZ2eCZmNiYiJiY2djLWZlZGJYYWZjZcRjYWdkR2dhYWG+Y2FmZmdmZ2VnEGZkYma+ZGFmZQhmZmdnPmFhY2QxZ2djZyRlZWFkNWFnZGdaYmZhYbVlZWRn1WZkY2QxY2NjZvZnZGFh5mJhY2PsYWJiYapjZGFkEGViZ2XRZGNiYkZkZWRlCmZiYmFiZWVkYkJhZmZhf2JiY2N+YWZlYmlkZWVmxGRjY2bzZWZhY/JjZ2djYGVlY2SkYmdhY75iZ2ZnEmRnZmdFYmZjZO5hZWRiu2NnZWRJYWFnZNJmY2FnbmZkZmeHZGNkZsRnZWJihGFkYmSvZWZjYn5lZGdib2JkY2OWZWdiZf5nYmRnu2FkZWH1YmZmYQZkYWJlZ2FkYmUbZmdkY8RhZ2dnjmNmZGe2ZmNlZTpnZmZlBmNlZ2erZmVmY3ZlZmdkdGVhYmeoZGZjZphhZ2Rk9WJnZGbkYmdhYlVjYWRkUmRhZmQ9YmRnZWhkYWRiemJiZGSWYmNjYRpkZ2NimmNiZmVDZGVlZd1iZWNmGmNmZGHWY2ZjY5xhY2ZiZmZnY2eHZGdnZDplYWJlMWJnYmMrYmFmYm5jZ2JhoGFnZmRtZ2ZhZ+pkZGFkmmVjYWelYWZmZX1hY2dnHGVmZ2OZZmZiZqVnZ2JnTWVlY2QAY2FkZ7VnYWViu2FiZGSIYmRkZJBhZWVm+2FjZWLFZWdnYpxmY2VhiWVlZ2I3Y2FiZO0v2RE=',
    'raw9': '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',
    'gzip': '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',
    'gzipname': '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',
    'empty': 'eJwDAAAAAAE=',
    'bomb': 'eNrtwQEBAAAAgiD/r25IQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAC8GyWMAAQ==',
}
S = {k: base64.b64decode(v) for k, v in STREAMS.items()}
W = {"zlib6": 15, "zlib1": 15, "zlib0": 15, "raw9": -15, "gzip": 31, "gzipname": 31, "empty": 15, "bomb": 15}
# (a fingerprint of the bytes: their CRC-32 and length; Sagebrush's hashlib is slow on megabytes, its crc32 isn't)
h = lambda b: "%08x:%d" % (zlib.crc32(b) & 0xFFFFFFFF, len(b))

def loop(stream, wbits, n):
    # CPython's idiom: give back unconsumed_tail until eof
    d = zlib.decompressobj(wbits)
    buf, outs, tails = stream, [], []
    for _ in range(200000):
        chunk = d.decompress(buf, n)
        outs.append(len(chunk))
        buf = d.unconsumed_tail
        tails.append(len(buf))
        if d.eof or (not chunk and not buf):
            break
    out = b"".join([])
    return d, outs, tails

for name in S:
    # (the 3 MB bomb in 1-byte calls is 200,000 calls, too slow for the harness's bound: its stops at 0, 7 and 4096)
    for n in ((0, 7, 4096) if name == "bomb" else (0, 1, 7, 4096)):
        d = zlib.decompressobj(W[name])
        buf, parts, lens, tails = S[name], [], [], []
        for _ in range(200000):
            chunk = d.decompress(buf, n)
            parts.append(chunk)
            lens.append(len(chunk))
            buf = d.unconsumed_tail
            tails.append(len(buf))
            if d.eof or (not chunk and not buf):
                break
        total = b"".join(parts)
        # (unconsumed_tail's length at a stop may differ from CPython's by the one byte in progress, which
        # CPython's zlib holds in its bit accumulator: its last value and its bound are compared, not every value)
        print(name, n, len(total), h(total), d.eof, len(d.unused_data), len(lens), h(repr(lens).encode()), tails[-1], all(t <= len(S[name]) for t in tails), max(lens))

# input in pieces, no max_length: the total, eof and unused_data
for name in ("zlib6", "raw9", "gzip", "gzipname", "zlib0"):
    for p in (1, 13, 997):
        d = zlib.decompressobj(W[name])
        s = S[name] + b"TRAILING"
        out = b"".join(d.decompress(s[i:i + p]) for i in range(0, len(s), p))
        print("pieces", name, p, len(out), h(out), d.eof, d.unused_data)

# data after the end, auto-detect, flush
d = zlib.decompressobj(15)
print("after", len(d.decompress(S["zlib6"] + b"xy")), d.unused_data, d.decompress(b"zz"), d.unused_data, d.eof)
for name in ("zlib6", "gzip"):
    d = zlib.decompressobj(47)
    print("auto", name, len(d.decompress(S[name])), d.eof)
d = zlib.decompressobj(15)
first = d.decompress(S["zlib6"], 100)
rest = d.flush(1)
print("flush", len(first), len(rest), d.eof, d.unconsumed_tail, d.flush())
d = zlib.decompressobj(15)
part = d.decompress(S["zlib6"][:-50])
print("truncated", len(part), d.eof, len(d.flush()), d.eof)

# the stored blocks CPython or Sagebrush writes itself (their layout differs; the data doesn't)
x = bytes(range(256)) * 600
d = zlib.decompressobj()
got = b""
buf = zlib.compress(x, 0)
while not d.eof:
    got += d.decompress(buf, 5000)
    buf = d.unconsumed_tail
print("stored own", got == x, d.eof)

# errors
def err(label, f):
    try:
        r = f()
        print(label, "no error", r if not isinstance(r, bytes) else len(r))
    except Exception as e:
        print(label, type(e).__name__, e)
bad = bytearray(S["zlib6"]); bad[-1] ^= 1
err("bad check", lambda: zlib.decompressobj().decompress(bytes(bad)))
err("bad header", lambda: zlib.decompressobj().decompress(b"\x78\x00" + S["zlib6"][2:]))
err("bad block type", lambda: zlib.decompressobj(-15).decompress(b"\x07\x00"))
badg = bytearray(S["gzip"]); badg[-5] ^= 1
err("bad crc", lambda: zlib.decompressobj(31).decompress(bytes(badg)))
badl = bytearray(S["gzip"]); badl[-1] ^= 1
err("bad length", lambda: zlib.decompressobj(31).decompress(bytes(badl)))
# gzip headers: reserved flags, FHCRC right and wrong, with FEXTRA, FNAME and FCOMMENT (the hardening review's ZLIB687-GZIPHDR-1)
g = S["gzip"]
def withflags(flg, extra=b"", name=b"", comment=b"", hcrc=None, flip=False):
    h = g[:3] + bytes([flg]) + g[4:10] + extra + name + comment
    if flg & 2:
        c = zlib.crc32(h) & 0xffff if hcrc is None else hcrc
        if flip:
            c ^= 1
        h += bytes([c & 255, c >> 8])
    return h + g[10:]
for label, s in [("reserved 0x20", withflags(0x20)), ("reserved 0x80", withflags(0x80)), ("fhcrc", withflags(2)), ("fhcrc flipped", withflags(2, flip=True)),
                 ("all fields", withflags(2 | 4 | 8 | 16, extra=b"\x04\x00ab\x01\x00"[:2] + b"abcd", name=b"n.txt\0", comment=b"c\0")),
                 ("all fields flipped", withflags(2 | 4 | 8 | 16, extra=b"\x04\x00abcd", name=b"n.txt\0", comment=b"c\0", flip=True))]:
    err("gzip " + label + " obj", lambda s=s: zlib.decompressobj(31).decompress(s))
    err("gzip " + label + " oneshot", lambda s=s: zlib.decompress(s, 31))
err("negative max_length", lambda: zlib.decompressobj().decompress(S["zlib6"], -1))
err("flush 0", lambda: zlib.decompressobj().flush(0))
err("wbits 99", lambda: zlib.decompressobj(99))
err("kw max_length", lambda: zlib.decompressobj().decompress(S["zlib6"], max_length=10))
print(type(zlib.decompressobj()).__name__, type(zlib.decompressobj()).__module__)
# the one-shot functions, unchanged
for name in ("zlib6", "zlib1", "zlib0", "raw9", "gzip", "gzipname", "empty", "bomb"):
    print("oneshot", name, h(zlib.decompress(S[name], W[name])))

# the test review's r687d pins: header errors as each byte comes, FDICT, the window size, a distance too far back
def bytewise(label, wbits, s):
    d = zlib.decompressobj(wbits)
    out = []
    for i in range(len(s)):
        try:
            out.append(d.decompress(s[i:i + 1]))
        except Exception as e:
            print(label, "byte", i, type(e).__name__, e)
            return
    print(label, "ok", h(b"".join(out)), d.eof, d.unused_data)
bytewise("gzip bytewise", 31, g)
bytewise("gzip reserved bytewise", 31, g[:3] + b"\x20" + g[4:])
bytewise("gzip method7 bytewise", 31, g[:2] + b"\x07" + g[3:])
bytewise("gzip badmagic bytewise", 31, b"\x1f\x8c" + g[2:])
bytewise("auto gzip bytewise", 47, g)
for n in (0, 1, 2, 3, 5, 9):
    err("gzip oneshot cut %d" % n, lambda n=n: zlib.decompress(g[:n], 31))
    err("auto oneshot cut %d" % n, lambda n=n: zlib.decompress(g[:n], 47))
err("gzip method7 oneshot", lambda: zlib.decompress(g[:2] + b"\x07" + g[3:], 31))
err("gzip method7 cut 3 obj", lambda: len(zlib.decompressobj(31).decompress(g[:2] + b"\x07")))
z = S["zlib6"]
err("zlib method7 obj", lambda: zlib.decompressobj().decompress(b"\x77\x09" + z[2:]))
err("zlib method7 oneshot", lambda: zlib.decompress(b"\x77\x09" + z[2:]))
# (FDICT: a preset dictionary, which needs zdict; zlib asks for it once the dictionary's 4-byte id has come)
fd = b"\x78\xbb" + b"\x00\x01\x00\x01" + z[2:]
for n in (2, 3, 5, 6, len(fd)):
    err("fdict obj %d" % n, lambda n=n: zlib.decompressobj().decompress(fd[:n]))
for n in (0, 1, 2, 5, 6, len(fd)):
    err("fdict oneshot %d" % n, lambda n=n: zlib.decompress(fd[:n]))
# (an 8-bit window: CINFO 0, stored blocks, and a 32 KiB stream read with smaller windows)
w8 = b"\x08\x1d" + zlib.compress(b"abcdefgh" * 40, 0)[2:]
for wb in (8, 9, 15, 0, 40, 47):
    err("w8 wbits %d obj" % wb, lambda wb=wb: h(zlib.decompressobj(wb).decompress(w8)))
    err("w8 wbits %d oneshot" % wb, lambda wb=wb: h(zlib.decompress(w8, wb)))
for wb in (8, 9, 14, 15, 40):
    err("zlib6 wbits %d obj" % wb, lambda wb=wb: h(zlib.decompressobj(wb).decompress(z)))
    err("zlib6 wbits %d oneshot" % wb, lambda wb=wb: h(zlib.decompress(z, wb)))
err("wbits 16 header", lambda: zlib.decompress(b"\x88\x98" + z[2:]))
# (zlib's windowBits: 16 is gzip and 32 either, each with the header's window; the one-shot refusal is zlib's -2)
for wb in (-16, -15, -8, -7, 0, 7, 8, 15, 16, 17, 23, 24, 31, 32, 33, 39, 40, 47, 48, 99):
    err("wbits %d" % wb, lambda wb=wb: type(zlib.decompressobj(wb)).__name__)
    err("wbits %d oneshot zlib" % wb, lambda wb=wb: h(zlib.decompress(z, wb)))
    err("wbits %d oneshot gzip" % wb, lambda wb=wb: h(zlib.decompress(g, wb)))
    err("wbits %d obj gzip" % wb, lambda wb=wb: h(zlib.decompressobj(wb).decompress(g)))
# (a raw fixed-Huffman block written bit by bit: "ab" then a match 5 back, too far; 5 bytes of input,
# so it is decoded on the careful path, never the fast path's 8-byte margin)
def far(lead, dcode):
    bits = []
    put = lambda v, k: bits.extend((v >> i) & 1 for i in range(k))
    code = lambda c, k: bits.extend((c >> i) & 1 for i in range(k - 1, -1, -1))
    put(1, 1); put(1, 2)
    for x in lead:
        code(0x30 + x, 8)
    code(1, 7); code(dcode, 5); put(0, (dcode - 2) // 2); code(0, 7)
    bits += [0] * (-len(bits) % 8)
    return bytes(sum(bits[i + j] << j for j in range(8)) for i in range(0, len(bits), 8))
fa = far(b"ab", 4)
print("far", fa.hex())
err("far oneshot", lambda: zlib.decompress(fa, -15))
err("far obj", lambda: zlib.decompressobj(-15).decompress(fa))
def ml1(s):
    d = zlib.decompressobj(-15); buf = s; got = []
    for _ in range(100):
        got.append(d.decompress(buf, 1)); buf = d.unconsumed_tail
        if d.eof or not buf: break
    return len(b"".join(got))
err("far ml1", lambda: ml1(fa))
for p in (1, 2):
    err("far pieces %d" % p, lambda p=p: [zlib.decompressobj(-15).decompress(fa[i:i + p]) for i in range(0, len(fa), p)] and 0)
# (the test review's r687e W2: CINFO 8 asks for a 64 KiB window, past any zlib's: refused even where wbits takes the header's own)
w64 = bytes([0x88, 0x1C]) + z[2:]
for wb in (0, 32):
    err("w64 wbits %d oneshot" % wb, lambda wb=wb: h(zlib.decompress(w64, wb)))
    err("w64 wbits %d obj" % wb, lambda wb=wb: h(zlib.decompressobj(wb).decompress(w64)))
# (zdict, a preset dictionary (#6374): streams CPython's compressobj(zdict=) made; raw deflate's dictionary is set at
# once, a zlib stream's when its header's dictionary id (the dictionary's Adler-32) has come, and gzip has none)
ZD = b"hello world, the quick brown fox"
ZX = b"the quick brown fox says hello world" * 3
zr = bytes.fromhex('c322a4509c5859ac9081d0482d3500')
zz = bytes.fromhex('78f9c3430bdcc322a4509c5859ac9081d0482d3500a3ae28ae')
err("zdict issue", lambda: zlib._ZlibDecompressor(-15, b'hello world').decompress(bytes.fromhex('cb403001')))
err("zdict issue obj", lambda: zlib.decompressobj(-15, b'hello world').decompress(bytes.fromhex('cb403001')))
for wb in (-15, -9):
    err("zdict raw %d" % wb, lambda wb=wb: zlib.decompressobj(wb, ZD).decompress(zr) == ZX)
for wb in (15, 0, 47, 32):
    err("zdict zlib %d" % wb, lambda wb=wb: zlib.decompressobj(wb, ZD).decompress(zz) == ZX)
err("zdict kw", lambda: zlib.decompressobj(wbits=-15, zdict=ZD).decompress(zr) == ZX)
for label, zd in (("bytearray", bytearray(ZD)), ("memoryview", memoryview(ZD)), ("long", b"x" * 40000 + ZD)):
    err("zdict raw " + label, lambda zd=zd: zlib.decompressobj(-15, zd).decompress(zr) == ZX)
    err("zdict zlib " + label, lambda zd=zd: zlib.decompressobj(15, zd).decompress(zz) == ZX)
err("zdict none raw", lambda: zlib.decompressobj(-15).decompress(zr))
err("zdict wrong raw", lambda: zlib.decompressobj(-15, b"x").decompress(zr))
err("zdict empty raw", lambda: zlib.decompressobj(-15, b"").decompress(zr))
err("zdict none zlib", lambda: zlib.decompressobj(15).decompress(zz))
err("zdict wrong zlib", lambda: zlib.decompressobj(15, b"other").decompress(zz))
err("zdict empty zlib", lambda: zlib.decompressobj(15, b"").decompress(zz))
err("zdict wrong zlib id only", lambda: zlib.decompressobj(15, b"other").decompress(zz[:6]))
err("zdict zlib id cut", lambda: zlib.decompressobj(15, b"other").decompress(zz[:5]))
err("zdict unused", lambda: (lambda d: [d.decompress(zz + b"tail") == ZX, d.unused_data, d.eof])(zlib.decompressobj(15, ZD)))
err("zdict plain zlib", lambda: h(zlib.decompressobj(15, ZD).decompress(z)))
err("zdict gzip", lambda: h(zlib.decompressobj(31, ZD).decompress(g)))
err("zdict auto gzip", lambda: h(zlib.decompressobj(47, ZD).decompress(g)))
bytewise("zdict none zlib bytewise", 15, zz)
# (_ZlibDecompressor's raw deflate; CPython 3.14's fails a zlib stream with a dictionary as a SystemError, not compared)
err("zdict decompressor", lambda: zlib._ZlibDecompressor(-15, ZD).decompress(zr) == ZX)
for wb, s in ((15, zz), (-15, zr)):
    def pieces(wb=wb, s=s):
        d = zlib.decompressobj(wb, ZD); out = b""
        for i in range(len(s)):
            out += d.decompress(s[i:i + 1])
        return [out == ZX, d.eof]
    err("zdict bytewise %d" % wb, pieces)
    err("zdict ml %d" % wb, lambda wb=wb, s=s: (lambda d: [d.decompress(s, 5), d.unconsumed_tail.hex(), d.eof])(zlib.decompressobj(wb, ZD)))
for label, zd in (("str", "abc"), ("int", 5), ("None", None)):
    err("zdict " + label, lambda zd=zd: zlib.decompressobj(15, zd))
err("zdict bad wbits first", lambda: zlib.decompressobj(99, "abc"))
# (the dictionary is the window's history: only its last 1 << |wbits| bytes, as zlib's inflateSetDictionary keeps)
big = b"".join(hashlib.sha256(b"%d" % i).digest() for i in range(32))
zb = {256: bytes.fromhex('c3e67f00'), 257: bytes.fromhex('c3160000'), 512: bytes.fromhex('c316ff00'), 513: bytes.fromhex('c3960000')}
for back, s in zb.items():
    for wb in (8, 9, 10):
        err("zdict window %d back %d" % (wb, back), lambda wb=wb, s=s, back=back: zlib.decompressobj(-wb, big).decompress(s) == big[-back:][:20])
zfar12 = bytes.fromhex('48e6ce70fcf31bcd9bc4e7cdd1f4467c7a0300628b28bb')
for wb in (12, 15, 0, 44, 47, 9):
    err("zdict window12 zlib %d" % wb, lambda wb=wb: zlib.decompressobj(wb, big).decompress(zfar12) == big[100:400] + big[700:1000])
# (zdict as zlib reads it (#10937's review): any buffer, a class's __buffer__ too, its layout and state read only when
# the dictionary is needed; a dictionary that fails is asked for again by each call, never by flush)
class ZExporter:
    def __buffer__(self, flags):
        return memoryview(b"hello world")
zi = bytes.fromhex('cb403001')
err("zdict exporter raw", lambda: zlib.decompressobj(-15, ZExporter()).decompress(zi))
err("zdict exporter decompressor", lambda: zlib._ZlibDecompressor(-15, ZExporter()).decompress(zi))
err("zdict exporter zlib unused", lambda: zlib.decompressobj(15, ZExporter()).decompress(S["zlib1"]) == zlib.decompress(S["zlib1"]))
# (a bytes or bytearray subclass's own __buffer__ is its buffer; one without is its bytes)
for base in (bytes, bytearray):
    ZSub = type("ZSub", (base,), {"__buffer__": lambda self, flags: memoryview(b"hello world")})
    ZPlain = type("ZPlain", (base,), {})
    err("zdict %s subclass raw" % base.__name__, lambda: zlib.decompressobj(-15, ZSub(b"HELLO WORLD")).decompress(zi).decode())
    err("zdict %s subclass decompressor" % base.__name__, lambda: zlib._ZlibDecompressor(-15, ZSub(b"HELLO WORLD")).decompress(zi).decode())
    err("zdict %s subclass zlib" % base.__name__, lambda: zlib.decompressobj(15, ZSub(b"x")).decompress(zz))
    err("zdict %s plain subclass raw" % base.__name__, lambda: zlib.decompressobj(-15, ZPlain(b"hello world")).decompress(zi).decode())
    err("zdict %s plain subclass zlib" % base.__name__, lambda: zlib.decompressobj(15, ZPlain(ZD)).decompress(zz) == ZX)
znc = memoryview(ZD)[::2]
err("zdict strided raw", lambda: zlib.decompressobj(-15, znc))
err("zdict strided zlib", lambda: zlib.decompressobj(15, znc).decompress(zz))
err("zdict strided gzip", lambda: h(zlib.decompressobj(31, znc).decompress(g)))
def released(wb, s, before):
    m = memoryview(ZD)
    if before:
        m.release()
    d = zlib.decompressobj(wb, m)
    m.release()
    return d.decompress(s)
for before in (False, True):
    err("zdict released zlib %s" % before, lambda before=before: released(15, zz, before))
    err("zdict released raw %s" % before, lambda before=before: released(-15, zr, before) == ZX)
def calls(zd, steps):
    d = zlib.decompressobj(15) if zd is None else zlib.decompressobj(15, zd)
    for s in steps:
        if callable(s):
            s()
            continue
        try:
            r = d.flush() if s == "flush" else d.decompress(s)
            print("  ", r == ZX if len(r) > 20 else r, end="")
        except Exception as e:
            print("  ", type(e).__name__, e, end="")
        print(" | tail", d.unconsumed_tail.hex(), "unused", d.unused_data, "eof", d.eof)
for zd in (None, b"x", znc):
    print("zdict calls", type(zd).__name__)
    calls(zd, [zz, b"ab", "flush", zz[:3], zz[6:]])
zb6 = bytearray(b"x" * len(ZD))
print("zdict fixed after a failure")
calls(zb6, [zz, lambda: zb6.__setitem__(slice(None), ZD), b"", zz[6:]])
zb6 = bytearray(b"x" * len(ZD))
calls(zb6, [zz[:6], lambda: zb6.__setitem__(slice(None), ZD), "flush", zz[6:]])
for label, zd in (("empty str", ""), ("None", None), ("int", 5)):
    err("zdict decompressor %s plain" % label, lambda zd=zd: zlib._ZlibDecompressor(15, zd).decompress(S["zlib1"]) == zlib.decompress(S["zlib1"]))
    err("zdict decompressor %s raw" % label, lambda zd=zd: zlib._ZlibDecompressor(-15, zd))
err("zdict decompressor strided raw", lambda: zlib._ZlibDecompressor(-15, znc))
# (the window between calls: a call's matches reach back over its own output and at most 1 << wbits bytes before it,
# with a dictionary or not; zlib's wbits, else the zlib header's, else gzip's 15)
d = zlib.decompressobj(-8, b"abc" + b"d" * 253)
err("zdict window split 1", lambda: d.decompress(bytes.fromhex("8b00")))
err("zdict window split 2", lambda: d.decompress(bytes.fromhex("060000")))
print("zdict window split eof", d.eof)
wr = bytes.fromhex("731ce900180000")
wd = zlib.decompress(wr, -15)
wz = lambda cinfo: bytes([cinfo << 4 | 8, (31 - ((cinfo << 4 | 8) << 8) % 31) % 31]) + wr + zlib.adler32(wd).to_bytes(4, "big")
wg = b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03" + wr + zlib.crc32(wd).to_bytes(4, "little") + len(wd).to_bytes(4, "little")
def wsplit(wb, s, n):
    d = zlib.decompressobj(wb)
    a = d.decompress(s, n)
    return [len(a), h(d.decompress(d.unconsumed_tail)), d.eof]
print("window data", h(wd))
for wb, s in ((-8, wr), (-9, wr), (-15, wr), (8, wz(0)), (9, wz(0)), (0, wz(0)), (40, wz(0)), (32, wz(0)), (47, wz(0)), (0, wz(1)),
              (24, wg), (25, wg), (16, wg), (31, wg), (40, wg), (32, wg)):
    for n in (1, 3, 200, 257, 258, 300):
        err("window %d %s %d" % (wb, s[:2].hex(), n), lambda wb=wb, s=s, n=n: wsplit(wb, s, n))
