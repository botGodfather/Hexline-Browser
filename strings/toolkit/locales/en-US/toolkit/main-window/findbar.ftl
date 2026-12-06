
## Hexline Browser: the find bar's wording from the design ("Aa", "Whole words", "1 of 3").

findbar-case-sensitive =
    .label = Aa
    .tooltiptext = Match case
findbar-entire-word =
    .label = Whole words
    .tooltiptext = Search whole words only
# Variables:
#   $current (Number): Index of the currently selected match
#   $total (Number): Total count of matches
findbar-found-matches =
    .value = { $current } of { $total }
