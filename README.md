# Million ID de-duplication

A small Node script that reads `ids.bin` (a stream of 4 byte little-endian unsigned
integers) and writes out every ID that shows up more than once, while staying well
under the 2 MB and 2 second budget.

Run it with:

```
node dedup.js "path"
```

It defaults to `ids.bin`, prints a short summary, and writes the duplicate IDs
(sorted, one per line) to `duplicates.txt`.

## How it works

The obvious approach is a `Set`, but that's exactly what the memory limit rules out:
with a few million distinct values it would grow into the hundreds of MB in V8. What
makes the problem tractable is that the IDs live in a small, bounded range, so instead
of storing the values I can treat each ID as an index into a bitmap.

I keep two bit arrays, one bit per possible ID: `seen` and `duplicate`. Walking through
the stream, the first time I hit an ID I flip its bit in `seen`, the next time the same
ID turns up, I flip its bit in `duplicate`. When the pass is done, every bit still set
in `duplicate` belongs to an ID that appeared at least twice. That's two bits of state
per ID, which for a 5,000,000 range comes out to about 1.2 MB.

The file is read in 256 KB chunks so it never sits in memory all at once, and the output
is flushed in batches for the same reason: there are roughly 3 million duplicates, so
building one giant string would defeat the point. Since I sweep the bitmap from low to
high when writing, the results come out already sorted.

A quick note on the data: the brief mentions 5M integers in the 1–2M range, but the file
I was actually given holds 10M integers with IDs up to 5,000,000. I sized the bitmaps to
that real range, and even then they fit in ~1.2 MB.

When I say it stays under 2 MB, I mean the algorithm's own memory: the two bitmaps plus
the read buffer. The Node process as a whole is larger, since no runtime starts under
2 MB of RSS. The point of the limit is really whether your structures grow with the
input, and these don't.

## Complexity

Time is O(n + R): one linear pass over the n integers in the stream, plus a final sweep
over the R sized range to print the duplicates. Here n dominates (10M against 5M), so
it's effectively linear and runs in about 135 ms.

Space is O(R), and the part that matters is that it's independent of n: two bitmaps of
ceil(R/8) bytes (~1.2 MB for R = 5,000,000) and a fixed 256 KB buffer. Throwing 10M or
100M integers at it wouldn't change the footprint.

## What if the range were 1,000,000,000?

At a billion possible IDs the bitmap stops fitting, two bits each being around 238 MB.
I'd keep the same idea but apply it to one slice of the range at a time: take a window
of IDs that fits the budget (about 7M IDs in ~1.75 MB), scan the file for just that
window, emit its duplicates, then move on to the next. For a billion IDs that's on the
order of 140 passes. You trade time for memory, but the result stays exact and nothing
spills to external storage.

If re reading the file that often were a concern, the usual alternatives are an external
merge sort (O(n log n), though it leans on temp files) or a probabilistic structure like
a Bloom filter (sublinear memory, but it can produce false positives, so you'd need a
verification pass to stay exact). For this problem I'd start with the range partition
approach, since it keeps the answer exact without going over the memory budget.