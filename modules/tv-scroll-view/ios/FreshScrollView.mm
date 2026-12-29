// Copyright (C) 2024-2026 Swissmakers GmbH
// Author: Michael André Reber
// License: AGPL-3.0-or-later
// https://github.com/getmatinee/matinee

// Keeps React Native from reusing a native scroll view, which carries the focus scroll of the last screen on and moves the new list out of view

#import <React/RCTScrollViewComponentView.h>

@implementation RCTScrollViewComponentView (FreshScrollView)

+ (BOOL)shouldBeRecycled
{
  return NO;
}

@end
