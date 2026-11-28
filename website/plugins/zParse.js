/*
  From https://github.com/zaibacu/zParse

  The MIT License (MIT)

  Copyright (c) 2013 Šarūnas Navickas

  Permission is hereby granted, free of charge, to any person obtaining a copy of
  this software and associated documentation files (the "Software"), to deal in
  the Software without restriction, including without limitation the rights to
  use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
  the Software, and to permit persons to whom the Software is furnished to do so,
  subject to the following conditions:

  The above copyright notice and this permission notice shall be included in all
  copies or substantial portions of the Software.

  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
  FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
  COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
  IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
  CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
var zParse = {
  //Function which does all the nasty job
  Parse: function(text){
    // Only http/https allowed in links and images (blocks javascript: XSS)
    function ok(u){ return /^https?:\/\//i.test(u) ? u : '#'; }

    text = text.replace(/\[b\](.*?)\[\/b\]/gi, '<b>$1</b>')
               .replace(/\[i\](.*?)\[\/i\]/gi, '<i>$1</i>')
               .replace(/\[u\](.*?)\[\/u\]/gi, '<u>$1</u>')
               .replace(/\[h\](.*?)\[\/h\]/gi, '<h3>$1</h3>')
               .replace(/\[img\](.*?)\[\/img\]/gi, function(m, u){
                 return '<img src="' + ok(u) + '" alt="image" class="maxwidthImg">';
               })
               .replace(/\[url\](.*?)\[\/url\]/gi, function(m, u){
                 return '<a href="' + ok(u) + '" target="_blank" rel="noopener">' + u + '</a>';
               })
               .replace(/\[url=(.*?)\](.*?)\[\/url\]/gi, function(m, u, t){
                 return '<a href="' + ok(u) + '" target="_blank" rel="noopener">' + t + '</a>';
               })
               .replace(/\[quote\](.*?)\[\/quote\]/gi, '<blockquote>$1</blockquote>');
    return text;
  },
  CleanCode: function(text){
    var search = Array(
        /</gi,
        />/gi
      );

    var replace = Array(
        '&lt;',
        '&gt;'
      );

    for(i in search)
    {
      text = text.replace(search[i],replace[i]);
    }
    return text;
  },

  //Function which handles 'code' tags
  BBCodeToHtml: function(text){ 
    text = text.replace(/\[code\]/gi, "%%%");
    text = text.replace(/\[\/code\]/gi, "%%%");
    var buff = text.split("%%%");
    var n_txt = "";
    var k = 0;
    for(i in buff)
    {
      if(k == 1)
    	  n_txt += "<pre class='code'>" + this.CleanCode(buff[i]) + "</pre>";
    	else
    	  n_txt += this.Parse(buff[i]);
    	k = 1 - k;
    }
    n_txt = n_txt.replace(/^\n+|\n+$/g, ""); //Trim leading line breaks in front and end of text
    n_txt = n_txt.replace(/\n/g, "<br />"); //Replace line breaks with HTML symbol for that
    return n_txt;
  }
};