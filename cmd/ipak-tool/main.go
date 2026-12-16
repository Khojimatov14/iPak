package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"github.com/Khojimatov14/iPak/internal/devtools"
	"os"
	"os/signal"
	"syscall"
)

func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if e := devtools.Run(ctx, os.Args[1:]); e != nil && !errors.Is(e, flag.ErrHelp) {
		fmt.Fprintln(os.Stderr, "ipak-tool:", e)
		os.Exit(1)
	}
}
