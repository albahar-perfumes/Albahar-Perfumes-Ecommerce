# Mobile shopping before and after, 2026-12-18

Local fixtures, 2026-12-18T11:38:55.512Z. Lighthouse 13.9.0 mobile, Chrome/149.0.7827.55.

All ten pages and languages passed the target of median cumulative layout shift below 0.1. The highest median fell from 0.03170 on Arabic checkout to 0.00496 on the Arabic cart. The product page recorded zero shift in all six loads after the fix.

Each value is the median of three cold loads. LCP measures the time in milliseconds until the largest visible content appears. Lighthouse scores performance out of 100.

| Page | Language | CLS before | CLS after | LCP before | LCP after | Score before | Score after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | Arabic | 0.00511 | 0.00000 | 2871 | 2825 | 77 | 83 |
| Home | English | 0.00000 | 0.00000 | 2877 | 2853 | 89 | 84 |
| Listing | Arabic | 0.00006 | 0.00000 | 2940 | 2927 | 93 | 91 |
| Listing | English | 0.00005 | 0.00000 | 2633 | 2622 | 96 | 96 |
| Product | Arabic | 0.00663 | 0.00000 | 3101 | 3077 | 93 | 92 |
| Product | English | 0.00666 | 0.00000 | 2737 | 2696 | 96 | 96 |
| Cart | Arabic | 0.01794 | 0.00496 | 965 | 945 | 97 | 93 |
| Cart | English | 0.00405 | 0.00168 | 888 | 876 | 99 | 96 |
| Checkout | Arabic | 0.03170 | 0.00010 | 963 | 967 | 98 | 90 |
| Checkout | English | 0.02791 | 0.00008 | 896 | 883 | 99 | 96 |

The biggest change on checkout came when the delivery estimate stopped pushing the form down. The overall performance score fell on seven rows, most on Arabic checkout. Its three scores ranged between 81 and 97. The measurements establish layout stability under these conditions, not a general speed improvement.

## Conditions

We ran `npm run perf:mobile` on the [baseline](2026-12-18-baseline.md) and again after the layout fixes. Both used the same Windows machine, Node 26.2.0, a 412 by 823 mobile viewport, simulated slow 4G and the same isolated production build settings. Each run opened a fresh browser context. API responses had a 300 ms delay and fonts had a 150 ms delay.

The catalogue had six synthetic products and local photos. The measured product had one photo and one review. Cart and checkout used one guest item. The announcement was off. These local results already met the target before the fix. They do not measure live customer sessions.

## Individual loads after the fixes

| Page | Language | CLS | LCP in ms | Performance out of 100 |
| --- | --- | --- | --- | --- |
| Home | ar | 0.00000, 0.00000, 0.00009 | 3440, 2807, 2825 | 77, 83, 84 |
| Home | en | 0.00000, 0.00000, 0.00000 | 2853, 2855, 2792 | 84, 83, 84 |
| Listing | ar | 0.00000, 0.00000, 0.00000 | 2960, 2927, 2925 | 91, 91, 90 |
| Listing | en | 0.00000, 0.00000, 0.00000 | 2622, 2677, 2617 | 93, 97, 96 |
| Product | ar | 0.00000, 0.00000, 0.00000 | 3074, 3077, 3139 | 90, 92, 92 |
| Product | en | 0.00000, 0.00000, 0.00000 | 2677, 2726, 2696 | 96, 92, 96 |
| Cart | ar | 0.00496, 0.00496, 0.00496 | 957, 945, 930 | 94, 93, 93 |
| Cart | en | 0.00168, 0.00168, 0.00168 | 884, 876, 874 | 96, 96, 96 |
| Checkout | ar | 0.00010, 0.00000, 0.00010 | 982, 910, 967 | 81, 97, 90 |
| Checkout | en | 0.00008, 0.00008, 0.00000 | 876, 883, 897 | 97, 96, 93 |
